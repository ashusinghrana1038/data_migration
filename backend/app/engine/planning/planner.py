"""Step 4: Deterministic Migration Plan Generator."""

from __future__ import annotations

import math
from typing import Any

from sqlalchemy.orm import Session

from backend.app.config import get_settings
from backend.app.core.exceptions import ConflictError
from backend.app.db.models import CanonicalObject, ExecutionLog, Migration, MigrationPlan
from backend.app.engine.mapping.dependency_graph import topological_sort_objects
from backend.app.pathways.registry import PathwayRegistry, get_pathway_registry


class MigrationPlanner:
    """Generates versioned, immutable execution plans from CanonicalObjects."""

    def __init__(self, pathway_registry: PathwayRegistry | None = None) -> None:
        self.pathway_registry = pathway_registry or get_pathway_registry()

    def generate_plan(self, migration: Migration, db: Session) -> MigrationPlan:
        objects = (
            db.query(CanonicalObject).filter(CanonicalObject.migration_id == migration.id).all()
        )
        if not objects:
            raise ConflictError("Cannot generate a plan before discovery and compatibility analysis.")

        pathway = self.pathway_registry.get(migration.source_type, migration.destination_type)
        defaults = get_settings().platform_defaults
        ordered = [
            o
            for o in topological_sort_objects(objects)
            if not o.excluded and (o.compatibility_status or "").upper() not in {"UNSUPPORTED", "MANUAL", "SKIPPED"}
        ]

        latest = (
            db.query(MigrationPlan)
            .filter(MigrationPlan.migration_id == migration.id)
            .order_by(MigrationPlan.version.desc())
            .first()
        )
        next_version = (latest.version + 1) if latest else 1

        execution_steps: list[dict[str, Any]] = []
        partition_strategies: dict[str, Any] = {}
        step_num = 1

        # Step 5: Schemas & base tables
        if migration.migrate_schema:
            for obj in ordered:
                if obj.object_type == "schema":
                    execution_steps.append(
                        {
                            "step": step_num,
                            "phase": "target_prep",
                            "action": "create_schema",
                            "source": obj.source_fqn,
                            "target": obj.target_fqn,
                        }
                    )
                    step_num += 1
            for obj in ordered:
                if obj.object_type == "table":
                    execution_steps.append(
                        {
                            "step": step_num,
                            "phase": "target_prep",
                            "action": "create_table",
                            "source": obj.source_fqn,
                            "target": obj.target_fqn,
                        }
                    )
                    step_num += 1

        # Steps 6-8: Data extraction, staging, and load
        if migration.migrate_data:
            for obj in ordered:
                if obj.object_type != "table":
                    continue
                row_count = int(obj.source_schema.get("row_count", 0))
                size_bytes = int(obj.source_schema.get("size_bytes", 0))
                strategy = pathway.choose_execution_strategy(row_count, size_bytes, defaults)
                num_partitions = max(1, math.ceil(max(row_count, 1) / strategy.partition_rows))

                partition_strategies[obj.source_fqn] = {
                    "target_fqn": obj.target_fqn,
                    "mode": strategy.mode,
                    "partition_rows": strategy.partition_rows,
                    "num_partitions": num_partitions,
                    "use_spark": strategy.use_spark,
                    "bulk_loader": strategy.bulk_loader,
                }
                execution_steps.append(
                    {
                        "step": step_num,
                        "phase": "data_movement",
                        "action": "extract_stage_load",
                        "source": obj.source_fqn,
                        "target": obj.target_fqn,
                        "partitions": num_partitions,
                        "use_spark": strategy.use_spark,
                    }
                )
                step_num += 1

        # Step 9: Deferred views, constraints & converted code objects
        skipped_table_fqns = {
            o.source_fqn.upper()
            for o in objects
            if o.object_type == "table"
            and (o.excluded or (o.compatibility_status or "").upper() in {"UNSUPPORTED", "MANUAL", "SKIPPED"})
        }
        if migration.migrate_schema:
            for obj in ordered:
                if obj.object_type in {"schema", "table"}:
                    continue
                if (obj.compatibility_status or "").upper() in {"MANUAL", "SKIPPED", "UNSUPPORTED"}:
                    continue
                if obj.object_type in {"primary_key", "foreign_key"}:
                    src_tbl = str((obj.source_schema or {}).get("table_fqn") or "").upper()
                    ref_tbl = str((obj.source_schema or {}).get("referenced_table_fqn") or "").upper()
                    if src_tbl in skipped_table_fqns or ref_tbl in skipped_table_fqns:
                        continue
                execution_steps.append(
                    {
                        "step": step_num,
                        "phase": "metadata_apply",
                        "action": f"apply_{obj.object_type}",
                        "source": obj.source_fqn,
                        "target": obj.target_fqn,
                    }
                )
                step_num += 1

        # Step 10: Validation
        for obj in ordered:
            if obj.object_type == "table":
                execution_steps.append(
                    {
                        "step": step_num,
                        "phase": "validation",
                        "action": "validate_table",
                        "source": obj.source_fqn,
                        "target": obj.target_fqn,
                    }
                )
                step_num += 1

        plan = MigrationPlan(
            migration_id=migration.id,
            version=next_version,
            execution_steps=execution_steps,
            partition_strategies=partition_strategies,
            is_approved=False,
        )
        db.add(plan)
        migration.current_step = 4
        db.add(
            ExecutionLog(
                migration_id=migration.id,
                step=4,
                level="INFO",
                message=f"Generated plan version {next_version} with {len(execution_steps)} steps.",
            )
        )
        db.commit()
        db.refresh(plan)

        from backend.app.engine.planning.wave_service import WaveService

        WaveService().generate_waves(migration, db)
        return plan
