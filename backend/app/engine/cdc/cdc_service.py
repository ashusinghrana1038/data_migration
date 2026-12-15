"""CDC Orchestration Service: dispatches incremental sync via pluggable CdcProvider."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy.orm import Session

from backend.app.adapters.base import get_cloud_adapters
from backend.app.connectors.registry import get_connector_registry
from backend.app.db.models import CanonicalObject, CdcCheckpoint, ExecutionLog, Migration
from backend.app.engine.cdc.base import CdcProvider
from backend.app.engine.cdc.snowflake_cdc import SnowflakeCdcProvider


def get_cdc_provider(source_type: str) -> CdcProvider:
    """Return the active CDC provider (extensible for future debezium_kafka)."""
    _ = source_type
    return SnowflakeCdcProvider()


class CdcService:
    """Runs incremental/CDC sync cycles and persists CdcCheckpoint state."""

    def sync_migration(self, migration: Migration, db: Session) -> list[dict[str, Any]]:
        adapters = get_cloud_adapters(migration.cloud_target)
        registry = get_connector_registry()
        src = registry.get_source(migration.source_type)
        dst = registry.get_destination(migration.destination_type)
        provider = get_cdc_provider(migration.source_type)

        tables = (
            db.query(CanonicalObject)
            .filter(
                CanonicalObject.migration_id == migration.id,
                CanonicalObject.object_type == "table",
                CanonicalObject.excluded.is_(False),
            )
            .all()
        )

        results: list[dict[str, Any]] = []
        src.connect(migration.source_config, adapters.secrets)
        dst.connect(migration.destination_config, adapters.secrets)
        try:
            for tbl in tables:
                cp = (
                    db.query(CdcCheckpoint)
                    .filter(
                        CdcCheckpoint.migration_id == migration.id,
                        CdcCheckpoint.table_fqn == tbl.source_fqn,
                    )
                    .first()
                )
                batch = provider.sync_table(
                    migration=migration,
                    table_obj=tbl,
                    checkpoint=cp,
                    adapters=adapters,
                    src_connector=src,
                    dst_connector=dst,
                )
                if cp is None:
                    cp = CdcCheckpoint(
                        migration_id=migration.id,
                        table_fqn=tbl.source_fqn,
                        provider_type=batch.provider_type,
                        watermark_column=batch.watermark_column,
                    )
                    db.add(cp)
                cp.last_offset_or_watermark = batch.new_watermark
                cp.last_synced_at = datetime.now(timezone.utc)
                cp.rows_upserted = (cp.rows_upserted or 0) + batch.rows_upserted
                cp.rows_deleted = (cp.rows_deleted or 0) + batch.rows_deleted
                cp.status = "SYNCED"
                results.append(
                    {
                        "table_fqn": batch.table_fqn,
                        "target_fqn": batch.target_fqn,
                        "provider_type": batch.provider_type,
                        "watermark_column": batch.watermark_column,
                        "new_watermark": batch.new_watermark,
                        "rows_upserted": batch.rows_upserted,
                    }
                )
            db.add(
                ExecutionLog(
                    migration_id=migration.id,
                    step=8,
                    level="INFO",
                    message=f"CDC sync completed for {len(results)} tables ({sum(r['rows_upserted'] for r in results)} rows).",
                )
            )
            db.commit()
        finally:
            src.close()
            dst.close()

        return results
