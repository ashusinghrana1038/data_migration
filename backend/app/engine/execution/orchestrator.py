"""Steps 6–9: Pathway-agnostic Migration Orchestrator with partition-level recovery."""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from backend.app.connectors.base import ColumnMetadata, PartitionSpec, TableMetadata
from backend.app.connectors.databricks.metadata_queries import add_primary_key_sql, create_view_sql
from backend.app.connectors.registry import ConnectorRegistry, get_connector_registry
from backend.app.core.exceptions import ConflictError
from backend.app.db.models import (
    CanonicalObject,
    ExecutionLog,
    Migration,
    MigrationPlan,
    MigrationStatus,
    MigrationWave,
    PartitionManifest,
    PartitionStatus,
    ValidationResult,
    ValidationStatus,
)
from backend.app.engine.execution.job_dispatcher import JobDispatcher
from backend.app.engine.mapping.dependency_graph import topological_sort_objects
from backend.app.engine.validation.validator import ValidationEngine


class MigrationOrchestrator:
    """Executes an approved MigrationPlan deterministically across Steps 6–9."""

    def __init__(
        self,
        connector_registry: ConnectorRegistry | None = None,
        dispatcher: JobDispatcher | None = None,
        validator: ValidationEngine | None = None,
    ) -> None:
        self.connector_registry = connector_registry or get_connector_registry()
        self.dispatcher = dispatcher or JobDispatcher()
        self.validator = validator or ValidationEngine(connector_registry=self.connector_registry)

    def execute(
        self,
        migration: Migration,
        db: Session,
        *,
        retry_only: bool = False,
        wave_number: int | None = None,
    ) -> Migration:
        plan = (
            db.query(MigrationPlan)
            .filter(MigrationPlan.migration_id == migration.id, MigrationPlan.is_approved.is_(True))
            .order_by(MigrationPlan.version.desc())
            .first()
        )
        if plan is None:
            raise ConflictError("Migration requires an approved plan before execution.")

        wave: MigrationWave | None = None
        allowed_tables: set[str] | None = None
        if wave_number is not None:
            wave = (
                db.query(MigrationWave)
                .filter(
                    MigrationWave.migration_id == migration.id,
                    MigrationWave.wave_number == wave_number,
                )
                .first()
            )
            if wave is None:
                raise ConflictError(f"Wave {wave_number} not found.")
            if wave.status not in {"APPROVED", "FAILED"}:
                raise ConflictError(f"Wave {wave_number} must be APPROVED before execution (status={wave.status}).")
            allowed_tables = set(wave.tables)
            wave.status = "RUNNING"
            db.commit()

        adapters = self.dispatcher.get_adapters(migration)
        src = self.connector_registry.get_source(migration.source_type)
        dst = self.connector_registry.get_destination(migration.destination_type)

        objects = (
            db.query(CanonicalObject).filter(CanonicalObject.migration_id == migration.id).all()
        )
        ordered = topological_sort_objects(objects)

        migration.status = MigrationStatus.RUNNING.value
        migration.error_message = None
        db.commit()

        try:
            src.connect(migration.source_config, adapters.secrets)
            dst.connect(migration.destination_config, adapters.secrets)

            # Step 6a: Target Preparation (skip if retrying failed partitions only)
            if migration.migrate_schema and not retry_only:
                migration.current_step = 6
                db.commit()
                prep_payload = [
                    {
                        "object_type": o.object_type,
                        "source_fqn": o.source_fqn,
                        "target_fqn": o.target_fqn,
                        "target_schema": o.target_schema,
                    }
                    for o in ordered
                    if o.object_type in {"schema", "table"}
                ]
                created = dst.create_target_objects(prep_payload)
                self._log(db, migration.id, 6, "INFO", f"Prepared {len(created)} target objects.")

            deferred_metadata = (
                self._build_deferred_metadata(migration, ordered, db)
                if migration.migrate_schema
                else []
            )

            # Step 6b: Partitioned Extraction, Staging, Databricks Spark Load & Metadata Apply
            if migration.migrate_data:
                self._ensure_partition_manifests(migration, plan, ordered, db)
                self._execute_data_movement(
                    migration,
                    plan,
                    ordered,
                    src,
                    dst,
                    adapters,
                    db,
                    allowed_tables=allowed_tables,
                    deferred_metadata=deferred_metadata,
                )
            elif deferred_metadata:
                migration.current_step = 6
                db.commit()
                run_info = self.dispatcher.dispatch_spark_transform(
                    adapters,
                    migration.id,
                    "metadata",
                    {
                        "run_manifest_payload": {
                            "migration_id": migration.id,
                            "source_type": migration.source_type,
                            "destination_type": migration.destination_type,
                            "items": [],
                            "deferred_metadata": deferred_metadata,
                        }
                    },
                )
                self._log_metadata_results(db, migration.id, run_info, len(deferred_metadata))

            # Step 8: Validation & Reconciliation
            migration.status = MigrationStatus.VALIDATING.value
            migration.current_step = 8
            db.commit()
            val_results = self.validator.validate_migration(migration, db)
            any_val_failed = any(r.status == ValidationStatus.FAIL.value for r in val_results)
            from backend.app.db.models import QuarantineRecord

            held_quarantine_count = (
                db.query(QuarantineRecord)
                .filter(
                    QuarantineRecord.migration_id == migration.id,
                    QuarantineRecord.status == "HELD",
                )
                .count()
            )
            has_warnings = any_val_failed or held_quarantine_count > 0

            # Step 9: Completion (execution succeeded; validation/quarantine issues are warnings)
            migration.current_step = 9
            if has_warnings:
                migration.status = MigrationStatus.COMPLETED_WITH_WARNINGS.value
                reasons = []
                if any_val_failed:
                    reasons.append("one or more validation checks flagged")
                if held_quarantine_count > 0:
                    reasons.append(f"{held_quarantine_count} quarantine batch(es) held")
                migration.error_message = "Completed with warnings: " + ", ".join(reasons) + "."
            else:
                migration.status = MigrationStatus.COMPLETED.value
                migration.error_message = None

            if wave is not None:
                wave.status = "COMPLETED"
            else:
                db.query(MigrationWave).filter(MigrationWave.migration_id == migration.id).update(
                    {"status": "COMPLETED"}
                )
            self._log(
                db,
                migration.id,
                9,
                "WARNING" if has_warnings else "INFO",
                f"Migration finished with status '{migration.status}'.",
            )
            db.commit()
            return migration

        except Exception as exc:
            migration.status = MigrationStatus.FAILED.value
            migration.error_message = str(exc)
            if wave is not None:
                wave.status = "FAILED"
            self._log(db, migration.id, migration.current_step, "ERROR", str(exc))
            db.commit()
            raise
        finally:
            src.close()
            dst.close()

    def _ensure_partition_manifests(
        self,
        migration: Migration,
        plan: MigrationPlan,
        ordered: list[CanonicalObject],
        db: Session,
    ) -> None:
        existing = (
            db.query(PartitionManifest)
            .filter(PartitionManifest.plan_id == plan.id)
            .all()
        )
        existing_keys = {(p.table_fqn, p.partition_index) for p in existing}

        new_manifests: list[PartitionManifest] = []
        for obj in ordered:
            if obj.object_type != "table":
                continue
            strategy = plan.partition_strategies.get(obj.source_fqn, {})
            key_column = strategy.get("key_column") or strategy.get("partition_column")
            num_parts = int(strategy.get("num_partitions", 1))
            if not key_column and num_parts > 1:
                num_parts = 1
            part_rows = int(strategy.get("partition_rows", 1))
            for idx in range(num_parts):
                if (obj.source_fqn, idx) in existing_keys:
                    continue
                new_manifests.append(
                    PartitionManifest(
                        migration_id=migration.id,
                        plan_id=plan.id,
                        table_fqn=obj.source_fqn,
                        partition_index=idx,
                        range_start=str(idx * part_rows) if num_parts > 1 else None,
                        range_end=str((idx + 1) * part_rows) if num_parts > 1 else None,
                        status=PartitionStatus.PENDING.value,
                    )
                )
        if new_manifests:
            db.add_all(new_manifests)
            db.commit()

    def _build_deferred_metadata(
        self,
        migration: Migration,
        ordered: list[CanonicalObject],
        db: Session,
    ) -> list[dict[str, Any]]:
        all_objs = db.query(CanonicalObject).filter(CanonicalObject.migration_id == migration.id).all()
        skipped_sources = {
            o.source_fqn.upper()
            for o in all_objs
            if o.object_type == "table"
            and (o.excluded or (o.compatibility_status or "").upper() in {"UNSUPPORTED", "MANUAL", "SKIPPED"})
        }
        skipped_targets = {
            (o.target_fqn or "").lower()
            for o in all_objs
            if o.object_type == "table"
            and (o.excluded or (o.compatibility_status or "").upper() in {"UNSUPPORTED", "MANUAL", "SKIPPED"})
        }
        deferred: list[dict[str, Any]] = []
        for o in ordered:
            if o.object_type in {"schema", "table"}:
                continue
            if o.excluded or (o.compatibility_status or "").upper() in {"UNSUPPORTED", "MANUAL", "SKIPPED"}:
                continue
            deps_upper = {str(d).upper() for d in (o.dependencies or [])}
            if deps_upper & skipped_sources or (o.target_fqn or "").lower() in skipped_targets:
                continue

            stmts = list((o.target_schema or {}).get("statements") or [])
            if o.object_type == "view" and o.translated_sql and not stmts:
                stmts = [create_view_sql(o.target_fqn, o.translated_sql)]
            elif o.object_type == "constraint" and not stmts and o.source_schema.get("primary_keys"):
                stmts = [
                    add_primary_key_sql(
                        o.target_fqn,
                        f"pk_{o.target_fqn.split('.')[-1]}",
                        o.source_schema.get("primary_keys", []),
                    )
                ]
            if not stmts:
                continue
            deferred.append(
                {
                    "object_type": o.object_type,
                    "source_fqn": o.source_fqn,
                    "target_fqn": o.target_fqn,
                    "statements": stmts,
                }
            )
        return deferred

    def _log_metadata_results(
        self,
        db: Session,
        migration_id: str,
        run_info: dict[str, Any],
        expected_count: int,
    ) -> None:
        meta_results = (run_info.get("results") or {}).get("metadata_results")
        if isinstance(meta_results, list):
            failed = [m for m in meta_results if m.get("status") == "FAILED"]
            succeeded = len(meta_results) - len(failed)
            self._log(
                db,
                migration_id,
                6,
                "INFO" if not failed else "ERROR",
                f"Applied {succeeded}/{len(meta_results)} metadata object(s) on Databricks Spark.",
            )
            if failed:
                first_err = failed[0].get("error") or "Metadata execution failed"
                raise RuntimeError(f"Databricks metadata failed for {failed[0].get('target_fqn')}: {first_err}")
        elif expected_count > 0:
            self._log(
                db,
                migration_id,
                6,
                "INFO",
                f"Applied {expected_count} metadata object(s) on Databricks Spark.",
            )

    def _execute_data_movement(
        self,
        migration: Migration,
        plan: MigrationPlan,
        ordered: list[CanonicalObject],
        src: Any,
        dst: Any,
        adapters: Any,
        db: Session,
        *,
        allowed_tables: set[str] | None = None,
        deferred_metadata: list[dict[str, Any]] | None = None,
    ) -> None:
        staging_prefix = self.dispatcher.staging_prefix(migration)
        table_objs = {
            o.source_fqn: o
            for o in ordered
            if o.object_type == "table" and (allowed_tables is None or o.source_fqn in allowed_tables)
        }

        use_spark_batch = hasattr(self.dispatcher, "dispatch_spark_transform") and bool(
            getattr(adapters.compute, "config_volume_path", "")
        )
        spark_batch_items: list[dict[str, Any]] = []
        spark_batch_manifests: list[PartitionManifest] = []
        spark_batch_targets: list[tuple[str, str, list[str]]] = []

        for table_fqn, obj in table_objs.items():
            manifests = (
                db.query(PartitionManifest)
                .filter(
                    PartitionManifest.plan_id == plan.id,
                    PartitionManifest.table_fqn == table_fqn,
                )
                .order_by(PartitionManifest.partition_index)
                .all()
            )
            tbl_meta = self._to_table_metadata(obj)

            # Step 6: Extract & stage only PENDING or FAILED partitions
            direct_spark_read = (
                migration.source_type.lower() == "databricks" and use_spark_batch
            )
            if direct_spark_read:
                for pm in manifests:
                    if pm.status != PartitionStatus.LOADED.value:
                        pm.status = PartitionStatus.STAGED.value
                        pm.error_message = None
                db.commit()
            else:
                for pm in manifests:
                    if pm.status == PartitionStatus.LOADED.value:
                        continue
                    if pm.status != PartitionStatus.STAGED.value or not pm.staging_uri:
                        migration.current_step = 6
                        db.commit()
                        try:
                            strategy = plan.partition_strategies.get(table_fqn, {})
                            spec = PartitionSpec(
                                table_fqn=table_fqn,
                                partition_index=pm.partition_index,
                                key_column=strategy.get("key_column") or strategy.get("partition_column"),
                                range_start=pm.range_start,
                                range_end=pm.range_end,
                            )
                            res = src.extract_data(tbl_meta, spec, staging_prefix, adapters.storage)
                            pm.staging_uri = res.staging_uri
                            pm.row_count = res.row_count
                            pm.checksum = res.checksum
                            pm.status = PartitionStatus.STAGED.value
                            pm.error_message = None
                            migration.current_step = 6
                            db.commit()
                        except Exception as exc:
                            pm.status = PartitionStatus.FAILED.value
                            pm.retry_count += 1
                            pm.error_message = str(exc)
                            db.commit()
                            raise

            # Write manifest.json for the table
            self.dispatcher.write_table_manifest(
                adapters,
                migration.id,
                table_fqn,
                [
                    {
                        "partition_index": pm.partition_index,
                        "staging_uri": pm.staging_uri,
                        "row_count": pm.row_count,
                        "checksum": pm.checksum,
                    }
                    for pm in manifests
                ],
            )

            # Step 6: Collect for batch Spark job OR load directly via DestinationConnector
            to_load = [pm for pm in manifests if pm.status != PartitionStatus.LOADED.value]
            if to_load:
                uris = [pm.staging_uri for pm in to_load if pm.staging_uri]
                if use_spark_batch:
                    storage_acct = getattr(adapters.storage, "account_name", "")
                    storage_cont = getattr(adapters.storage, "container", "")
                    abs_table_base = (
                        uris[0].rsplit("/", 1)[0]
                        if uris
                        else (
                            f"abfss://{storage_cont}@{storage_acct}.dfs.core.windows.net/"
                            f"{staging_prefix.strip('/')}/{table_fqn.replace('.', '/')}"
                            if (storage_acct and storage_cont)
                            else f"{staging_prefix}/{table_fqn.replace('.', '/')}"
                        )
                    )
                    transformed_uri = (
                        f"{abs_table_base}/transformed"
                        if migration.destination_type != "databricks"
                        else None
                    )
                    from backend.app.db.models import DataQualityRule

                    dq_rows = (
                        db.query(DataQualityRule)
                        .filter(
                            DataQualityRule.migration_id == migration.id,
                            DataQualityRule.table_fqn == table_fqn.upper(),
                            DataQualityRule.enabled.is_(True),
                        )
                        .all()
                    )
                    quarantine_uri = f"{abs_table_base}/quarantine"
                    raw_cols = obj.target_schema.get("columns", [])
                    if migration.destination_type.lower() == "snowflake":
                        from backend.app.pathways.databricks_to_snowflake.dialect import (
                            to_spark_cast_type,
                        )

                        col_mappings = [
                            {**c, "spark_type": to_spark_cast_type(str(c.get("target_type") or ""))}
                            if c.get("target_type")
                            else c
                            for c in raw_cols
                        ]
                    else:
                        col_mappings = raw_cols
                    spark_batch_items.append(
                        {
                            "table_fqn": table_fqn,
                            "source_table_fqn": table_fqn if direct_spark_read else None,
                            "target_fqn": obj.target_fqn,
                            "staging_uris": uris,
                            "transformed_staging_uri": transformed_uri,
                            "column_mappings": col_mappings,
                            "dq_rules": [
                                {"column_name": r.column_name, "rule_type": r.rule_type, "params": r.params, "action": r.action}
                                for r in dq_rows
                            ],
                            "quarantine_uri": quarantine_uri,
                            "overwrite": (migration.migration_type == "full"),
                        }
                    )
                    spark_batch_manifests.extend(to_load)
                    if transformed_uri:
                        spark_batch_targets.append((obj.target_fqn, table_fqn, [transformed_uri]))
                else:
                    migration.current_step = 6
                    db.commit()
                    try:
                        dst.load_data(obj.target_fqn, uris, adapters.storage)
                        for pm in to_load:
                            pm.status = PartitionStatus.LOADED.value
                            pm.error_message = None
                        db.commit()
                    except Exception as exc:
                        for pm in to_load:
                            pm.status = PartitionStatus.FAILED.value
                            pm.retry_count += 1
                            pm.error_message = str(exc)
                        db.commit()
                        raise
                    self._log(
                        db,
                        migration.id,
                        6,
                        "INFO",
                        f"Loaded {len(manifests)} partition(s) into {obj.target_fqn}.",
                        table_fqn=table_fqn,
                    )

        is_snowflake_target = migration.destination_type.lower() == "snowflake"
        spark_deferred_metadata = [] if is_snowflake_target else (deferred_metadata or [])

        if use_spark_batch and (spark_batch_items or spark_deferred_metadata):
            migration.current_step = 6
            db.commit()
            try:
                run_info = self.dispatcher.dispatch_spark_transform(
                    adapters,
                    migration.id,
                    "batch",
                    {
                        "run_manifest_payload": {
                            "migration_id": migration.id,
                            "source_type": migration.source_type,
                            "destination_type": migration.destination_type,
                            "items": spark_batch_items,
                            "deferred_metadata": spark_deferred_metadata,
                        }
                    },
                )
                for target_fqn, _, transformed_uris in spark_batch_targets:
                    dst.load_data(target_fqn, transformed_uris, adapters.storage)
                for pm in spark_batch_manifests:
                    pm.status = PartitionStatus.LOADED.value
                    pm.error_message = None
                db.commit()
                if is_snowflake_target and deferred_metadata and hasattr(dst, "_execute_sql"):
                    applied = 0
                    for meta in deferred_metadata:
                        for stmt in meta.get("statements") or []:
                            if stmt and stmt.strip():
                                dst._execute_sql(stmt)
                                applied += 1
                    self._log(
                        db,
                        migration.id,
                        6,
                        "INFO",
                        f"Applied {applied} metadata statement(s) on Snowflake target.",
                    )
                spark_results = (run_info.get("results") or {}).get("results") or []
                if spark_results:
                    from backend.app.engine.quality.quality_service import QualityService

                    source_by_target = {
                        (obj.target_fqn or "").lower(): obj.source_fqn
                        for obj in table_objs.values()
                    }
                    q_count = QualityService().ingest_quarantine_results(
                        migration.id, spark_results, source_by_target, db
                    )
                    if q_count > 0:
                        self._log(
                            db,
                            migration.id,
                            7,
                            "WARNING",
                            f"Quarantined bad rows for {q_count} table(s). Review in Step 7 · Quarantine.",
                        )
                self._log(
                    db,
                    migration.id,
                    6,
                    "INFO",
                    f"Spark batch job completed for {len(spark_batch_items)} tables "
                    f"(run_id={run_info.get('run_id')}, url={run_info.get('run_page_url')}).",
                )
                if deferred_metadata:
                    self._log_metadata_results(db, migration.id, run_info, len(deferred_metadata))
                if run_info.get("logs"):
                    self._log(db, migration.id, 6, "INFO", run_info["logs"])
            except Exception as exc:
                for pm in spark_batch_manifests:
                    pm.status = PartitionStatus.FAILED.value
                    pm.retry_count += 1
                    pm.error_message = str(exc)
                db.commit()
                raise

    @staticmethod
    def _to_table_metadata(obj: CanonicalObject) -> TableMetadata:
        parts = obj.source_fqn.split(".")
        raw_cols = obj.source_schema.get("columns", []) or []
        cols = [
            ColumnMetadata(
                name=c["name"],
                data_type=c.get("data_type", ""),
                nullable=bool(c.get("nullable", True)),
                precision=c.get("precision"),
                scale=c.get("scale"),
            )
            for c in raw_cols
            if isinstance(c, dict) and c.get("name")
        ]
        return TableMetadata(
            database=parts[0] if len(parts) >= 3 else "default",
            schema=parts[1] if len(parts) >= 2 else "default",
            name=parts[-1],
            columns=cols,
            row_count=int(obj.source_schema.get("row_count", 0)),
            size_bytes=int(obj.source_schema.get("size_bytes", 0)),
        )

    @staticmethod
    def _log(
        db: Session,
        migration_id: str,
        step: int,
        level: str,
        message: str,
        table_fqn: str | None = None,
    ) -> None:
        db.add(
            ExecutionLog(
                migration_id=migration_id,
                step=step,
                table_fqn=table_fqn,
                level=level,
                message=message,
            )
        )
        db.commit()

    def build_report(self, migration: Migration, db: Session) -> dict[str, Any]:
        objects = db.query(CanonicalObject).filter(CanonicalObject.migration_id == migration.id).all()
        partitions = (
            db.query(PartitionManifest).filter(PartitionManifest.migration_id == migration.id).all()
        )
        validations = (
            db.query(ValidationResult).filter(ValidationResult.migration_id == migration.id).all()
        )
        manual_or_skipped = [
            {
                "source_fqn": o.source_fqn,
                "object_type": o.object_type,
                "status": "Excluded" if o.excluded else o.compatibility_status,
                "warnings": o.warnings or [],
            }
            for o in objects
            if o.excluded or (o.compatibility_status or "").upper() in {"MANUAL", "SKIPPED", "UNSUPPORTED"}
        ]
        failed_partitions = [
            {
                "table_fqn": p.table_fqn,
                "partition_index": p.partition_index,
                "retry_count": p.retry_count,
                "error_message": p.error_message or "Unknown error",
            }
            for p in partitions
            if p.status == "FAILED"
        ]
        return {
            "migration_id": migration.id,
            "name": migration.name,
            "pathway": f"{migration.source_type} -> {migration.destination_type}",
            "cloud_target": migration.cloud_target,
            "status": migration.status,
            "current_step": migration.current_step,
            "summary": {
                "total_objects": len(objects),
                "total_partitions": len(partitions),
                "total_rows_staged": sum(p.row_count for p in partitions),
                "retries_total": sum(p.retry_count for p in partitions),
                "validation_passed": sum(1 for v in validations if v.status == "PASS"),
                "validation_failed": sum(1 for v in validations if v.status == "FAIL"),
                "manual_or_skipped": len(manual_or_skipped),
                "failed_partitions": len(failed_partitions),
            },
            "manual_or_skipped_objects": manual_or_skipped,
            "failed_partitions": failed_partitions,
            "validations": [
                {
                    "table_fqn": v.table_fqn,
                    "check_type": v.check_type,
                    "source_value": v.source_value,
                    "target_value": v.target_value,
                    "status": v.status,
                }
                for v in validations
            ],
            "created_at": migration.created_at,
            "updated_at": migration.updated_at,
        }
