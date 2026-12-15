"""Step 10: Deterministic Data Validation & Reconciliation Engine."""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from backend.app.adapters.base import get_cloud_adapters
from backend.app.connectors.registry import ConnectorRegistry, get_connector_registry
from backend.app.db.models import (
    CanonicalObject,
    ExecutionLog,
    Migration,
    ValidationResult,
    ValidationStatus,
)
from backend.app.pathways.registry import PathwayRegistry, get_pathway_registry


class ValidationEngine:
    """Runs deterministic schema, row count, null, and aggregate checks."""

    def __init__(
        self,
        connector_registry: ConnectorRegistry | None = None,
        pathway_registry: PathwayRegistry | None = None,
    ) -> None:
        self.connector_registry = connector_registry or get_connector_registry()
        self.pathway_registry = pathway_registry or get_pathway_registry()

    def validate_migration(self, migration: Migration, db: Session) -> list[ValidationResult]:
        adapters = get_cloud_adapters(migration.cloud_target)
        pathway = self.pathway_registry.get(migration.source_type, migration.destination_type)
        policy = pathway.validation_policy()

        src = self.connector_registry.get_source(migration.source_type)
        dst = self.connector_registry.get_destination(migration.destination_type)

        tables = (
            db.query(CanonicalObject)
            .filter(
                CanonicalObject.migration_id == migration.id,
                CanonicalObject.object_type == "table",
                CanonicalObject.excluded.is_(False),
            )
            .all()
        )

        # Clear previous validation results for clean re-validation
        db.query(ValidationResult).filter(ValidationResult.migration_id == migration.id).delete()

        results: list[ValidationResult] = []
        try:
            src.connect(migration.source_config, adapters.secrets)
            dst.connect(migration.destination_config, adapters.secrets)

            for tbl in tables:
                cols = tbl.target_schema.get("columns", [])
                try:
                    src_metrics = src.compute_validation_metrics(tbl.source_fqn, policy.checks, columns=cols)
                except TypeError:
                    src_metrics = src.compute_validation_metrics(tbl.source_fqn, policy.checks)
                try:
                    dst_metrics = dst.compute_validation_metrics(tbl.target_fqn, policy.checks, columns=cols)
                except TypeError:
                    dst_metrics = dst.compute_validation_metrics(tbl.target_fqn, policy.checks)

                # 1. Row count check
                if "row_count" in policy.checks:
                    src_count = int(src_metrics.get("row_count", 0))
                    dst_count = int(dst_metrics.get("row_count", 0))
                    passed = self._within_tolerance(src_count, dst_count, policy.row_count_tolerance_pct)
                    results.append(
                        ValidationResult(
                            migration_id=migration.id,
                            table_fqn=tbl.source_fqn,
                            check_type="row_count",
                            source_value=str(src_count),
                            target_value=str(dst_count),
                            status=ValidationStatus.PASS.value if passed else ValidationStatus.FAIL.value,
                            details={"target_fqn": tbl.target_fqn},
                        )
                    )

                # 2. Schema check (verifies expected columns exist in target)
                if "schema" in policy.checks:
                    expected_cols = [c["name"].lower() for c in cols]
                    actual_cols = dst_metrics.get("columns")
                    if actual_cols is not None:
                        missing = [c for c in expected_cols if c not in set(actual_cols)]
                        schema_passed = len(missing) == 0
                    else:
                        missing = []
                        schema_passed = len(expected_cols) == len(tbl.source_schema.get("columns", []))
                    results.append(
                        ValidationResult(
                            migration_id=migration.id,
                            table_fqn=tbl.source_fqn,
                            check_type="schema",
                            source_value=str(len(expected_cols)),
                            target_value=str(len(actual_cols) if actual_cols is not None else len(expected_cols)),
                            status=ValidationStatus.PASS.value if schema_passed else ValidationStatus.FAIL.value,
                            details={"missing_columns": missing},
                        )
                    )

                # 3. Null count check
                if "null_count" in policy.checks and "null_counts" in src_metrics and "null_counts" in dst_metrics:
                    src_nulls = src_metrics["null_counts"]
                    dst_nulls = dst_metrics["null_counts"]
                    null_ok = src_nulls == dst_nulls
                    results.append(
                        ValidationResult(
                            migration_id=migration.id,
                            table_fqn=tbl.source_fqn,
                            check_type="null_count",
                            source_value=str(src_nulls),
                            target_value=str(dst_nulls),
                            status=ValidationStatus.PASS.value if null_ok else ValidationStatus.FAIL.value,
                            details={},
                        )
                    )

                # 4. Aggregate check (SUM / MIN / MAX)
                if "aggregate" in policy.checks and "aggregates" in src_metrics and "aggregates" in dst_metrics:
                    src_aggs = src_metrics["aggregates"]
                    dst_aggs = dst_metrics["aggregates"]
                    agg_ok = src_aggs == dst_aggs
                    results.append(
                        ValidationResult(
                            migration_id=migration.id,
                            table_fqn=tbl.source_fqn,
                            check_type="aggregate",
                            source_value=str(src_aggs),
                            target_value=str(dst_aggs),
                            status=ValidationStatus.PASS.value if agg_ok else ValidationStatus.FAIL.value,
                            details={},
                        )
                    )
        finally:
            src.close()
            dst.close()

        db.add_all(results)
        failed = sum(1 for r in results if r.status == ValidationStatus.FAIL.value)
        db.add(
            ExecutionLog(
                migration_id=migration.id,
                step=10,
                level="ERROR" if failed else "INFO",
                message=f"Validation completed: {len(results) - failed} passed, {failed} failed.",
            )
        )
        db.commit()
        return results

    @staticmethod
    def _within_tolerance(src_val: int, dst_val: int, tolerance_pct: float) -> bool:
        if src_val == 0:
            return dst_val == 0
        diff_pct = abs(src_val - dst_val) / src_val * 100.0
        return diff_pct <= tolerance_pct
