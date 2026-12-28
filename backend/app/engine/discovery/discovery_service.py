"""Step 2: Generic Connection & Metadata Discovery Service."""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from backend.app.adapters.base import get_cloud_adapters
from backend.app.connectors.registry import ConnectorRegistry, get_connector_registry
from backend.app.db.models import DiscoverySnapshot, ExecutionLog, Migration, MigrationStatus


class DiscoveryService:
    """Connects to source & destination via ConnectorRegistry and persists snapshots."""

    def __init__(self, registry: ConnectorRegistry | None = None) -> None:
        self.registry = registry or get_connector_registry()

    def _test_side(self, side: str, system_type: str, config: dict[str, Any], cloud_target: str) -> dict[str, Any]:
        adapters = get_cloud_adapters(cloud_target)
        connector = (
            self.registry.get_source(system_type)
            if side == "source"
            else self.registry.get_destination(system_type)
        )
        try:
            connector.connect(config, adapters.secrets)
            caps = connector.get_capabilities()
            return {"system": caps.system_name, "status": "connected", "ok": True}
        finally:
            connector.close()

    def test_source_connection(self, migration: Migration) -> dict[str, Any]:
        result = self._test_side("source", migration.source_type, migration.source_config, migration.cloud_target)
        return {"migration_id": migration.id, "side": "source", **result}

    def test_destination_connection(self, migration: Migration) -> dict[str, Any]:
        result = self._test_side("destination", migration.destination_type, migration.destination_config, migration.cloud_target)
        return {"migration_id": migration.id, "side": "destination", **result}

    def test_connections(self, migration: Migration) -> dict[str, Any]:
        src = self._test_side("source", migration.source_type, migration.source_config, migration.cloud_target)
        dst = self._test_side("destination", migration.destination_type, migration.destination_config, migration.cloud_target)
        return {
            "migration_id": migration.id,
            "source": {"system": src["system"], "status": src["status"]},
            "destination": {"system": dst["system"], "status": dst["status"]},
        }

    def run_discovery(self, migration: Migration, db: Session) -> dict[str, Any]:
        adapters = get_cloud_adapters(migration.cloud_target)
        src = self.registry.get_source(migration.source_type)
        dst = self.registry.get_destination(migration.destination_type)

        migration.status = MigrationStatus.DISCOVERING.value
        migration.current_step = 2
        db.add(
            ExecutionLog(
                migration_id=migration.id,
                step=2,
                level="INFO",
                message=f"Starting discovery: connecting to {migration.source_type}...",
            )
        )
        db.commit()

        try:
            src.connect(migration.source_config, adapters.secrets)
            src_caps = src.get_capabilities()
            db.add(
                ExecutionLog(
                    migration_id=migration.id,
                    step=2,
                    level="INFO",
                    message=f"Connected to {src_caps.system_name}. Extracting tables, views, procedures & functions...",
                )
            )
            db.commit()
            raw_meta = src.extract_metadata(migration.scope)
        finally:
            src.close()

        db.add(
            ExecutionLog(
                migration_id=migration.id,
                step=2,
                level="INFO",
                message=f"Connecting to destination ({migration.destination_type}) to verify capabilities...",
            )
        )
        db.commit()

        try:
            dst.connect(migration.destination_config, adapters.secrets)
            dst_caps = dst.get_capabilities()
        finally:
            dst.close()

        src_snapshot = DiscoverySnapshot(
            migration_id=migration.id,
            side="source",
            raw_metadata=raw_meta,
            capabilities=src_caps.__dict__,
        )
        dst_snapshot = DiscoverySnapshot(
            migration_id=migration.id,
            side="destination",
            raw_metadata={},
            capabilities=dst_caps.__dict__,
        )
        db.add_all([src_snapshot, dst_snapshot])
        db.add(
            ExecutionLog(
                migration_id=migration.id,
                step=2,
                level="INFO",
                message=(
                    f"Discovered {len(raw_meta.get('tables', []))} tables and "
                    f"{len(raw_meta.get('views', []))} views from {migration.source_type}."
                ),
            )
        )
        migration.current_step = 3
        db.commit()
        return raw_meta
