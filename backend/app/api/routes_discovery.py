"""Steps 2–3: Catalog browse, connection test, discovery, and unified AutoMapper endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from backend.app.api.schemas import (
    ActionAcceptedResponse,
    CanonicalObjectOverrideRequest,
)
from backend.app.core.exceptions import NotFoundError
from backend.app.db.models import (
    CanonicalObject,
    ConnectorConnection,
    DiscoverySnapshot,
    Migration,
)
from backend.app.db.session import get_db
from backend.app.engine.discovery.discovery_service import DiscoveryService
from backend.app.engine.mapping.compatibility_engine import CompatibilityEngine
from backend.app.engine.mapping.dependency_graph import (
    build_dependency_graph,
    build_dependency_graph_from_discovery,
)

router = APIRouter(prefix="/migrations/{migration_id}", tags=["Discovery & Mappings"])
catalog_router = APIRouter(prefix="/catalog", tags=["Catalog"])

_CATALOG_CACHE: dict[tuple[str, str, str, str, str], tuple[float, dict]] = {}
_CATALOG_TTL_SECONDS = 300.0


@catalog_router.post("/browse")
def browse_source_catalog(payload: dict, db: Session = Depends(get_db)) -> dict:
    """Browse available databases, schemas, and tables from a source connector."""
    from backend.app.adapters.base import get_cloud_adapters
    from backend.app.api.routes_migrations import (
        _apply_connection_defaults,
        _merge_saved_connection_config,
    )
    from backend.app.connectors.registry import get_connector_registry

    source_connection_id = payload.get("source_connection_id")
    if source_connection_id:
        src_conn = db.get(ConnectorConnection, source_connection_id)
        if src_conn is None:
            raise NotFoundError(f"Source connector '{source_connection_id}' not found.")
        source_type = src_conn.connector_type.lower()
        source_config = _merge_saved_connection_config(
            src_conn.config, payload.get("source_config") or {}
        )
        cloud_target = str(payload.get("cloud_target") or src_conn.cloud_target or "azure")
    else:
        source_type = str(payload.get("source_type", "snowflake")).lower()
        source_config = _apply_connection_defaults(
            source_type, payload.get("source_config") or {}
        )
        cloud_target = str(payload.get("cloud_target", "azure"))
    database = payload.get("database")
    schema = payload.get("schema")

    import time
    cache_key = (
        source_type,
        str(source_config.get("account", "")),
        str(source_config.get("user", "")),
        str(database or ""),
        str(schema or ""),
    )
    cached = _CATALOG_CACHE.get(cache_key)
    if cached and (time.monotonic() - cached[0]) < _CATALOG_TTL_SECONDS:
        return cached[1]

    adapters = get_cloud_adapters(cloud_target)
    src = get_connector_registry().get_source(source_type)
    try:
        src.connect(source_config, adapters.secrets)
        if source_type == "snowflake":
            with src._conn.cursor() as cur:
                if not database:
                    cur.execute("SHOW DATABASES")
                    dbs = [row[1] for row in cur.fetchall() if len(row) > 1]
                    res = {"databases": dbs, "schemas": [], "tables": []}
                    _CATALOG_CACHE[cache_key] = (time.monotonic(), res)
                    return res
                if not schema:
                    cur.execute(f"SHOW SCHEMAS IN DATABASE {database}")
                    schs = [
                        row[1]
                        for row in cur.fetchall()
                        if len(row) > 1 and str(row[1]).upper() != "INFORMATION_SCHEMA"
                    ]
                    res = {"databases": [database], "schemas": schs, "tables": []}
                    _CATALOG_CACHE[cache_key] = (time.monotonic(), res)
                    return res
                cur.execute(f"SHOW TABLES IN {database}.{schema}")
                tbls = [row[1] for row in cur.fetchall() if len(row) > 1]
                res = {"databases": [database], "schemas": [schema], "tables": tbls}
                _CATALOG_CACHE[cache_key] = (time.monotonic(), res)
                return res
        if source_type == "databricks":
            if not database:
                _, rows = src._execute_sql("SHOW CATALOGS")
                dbs = [str(r[0]) for r in rows if r and r[0]]
                res = {"databases": dbs, "schemas": [], "tables": []}
                _CATALOG_CACHE[cache_key] = (time.monotonic(), res)
                return res
            if not schema:
                _, rows = src._execute_sql(f"SHOW SCHEMAS IN `{database}`")
                schs = [
                    str(r[0])
                    for r in rows
                    if r and r[0] and str(r[0]).lower() != "information_schema"
                ]
                res = {"databases": [database], "schemas": schs, "tables": []}
                _CATALOG_CACHE[cache_key] = (time.monotonic(), res)
                return res
            _, rows = src._execute_sql(f"SHOW TABLES IN `{database}`.`{schema}`")
            tbls = [str(r[1]) for r in rows if r and len(r) > 1 and r[1]]
            res = {"databases": [database], "schemas": [schema], "tables": tbls}
            _CATALOG_CACHE[cache_key] = (time.monotonic(), res)
            return res
        res = src.discover({"database": database, "schemas": [schema] if schema else []})
        return {
            "databases": res.databases,
            "schemas": res.schemas,
            "tables": [t.name for t in res.tables],
        }
    finally:
        src.close()


@router.post("/connections/test")
def test_connections(migration_id: str, db: Session = Depends(get_db)) -> dict:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    return DiscoveryService().test_connections(migration)


@router.post("/connections/test/source")
def test_source_connection(migration_id: str, db: Session = Depends(get_db)) -> dict:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    return DiscoveryService().test_source_connection(migration)


@router.post("/connections/test/destination")
def test_destination_connection(migration_id: str, db: Session = Depends(get_db)) -> dict:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    return DiscoveryService().test_destination_connection(migration)


@router.post("/discovery", response_model=ActionAcceptedResponse)
def run_discovery(migration_id: str, db: Session = Depends(get_db)) -> ActionAcceptedResponse:
    """Run Step 2 Discovery only (captures source & destination snapshots)."""
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    raw_meta = DiscoveryService().run_discovery(migration, db)
    return ActionAcceptedResponse(
        migration_id=migration_id,
        status=migration.status,
        message="Discovery completed.",
        details={
            "tables_discovered": len(raw_meta.get("tables", [])),
            "views_discovered": len(raw_meta.get("views", [])),
            "code_objects_discovered": len(raw_meta.get("code_objects", [])),
        },
    )


@router.get("/discovery")
def get_discovery_snapshots(migration_id: str, db: Session = Depends(get_db)) -> list[dict]:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    snaps = (
        db.query(DiscoverySnapshot)
        .filter(DiscoverySnapshot.migration_id == migration_id)
        .order_by(DiscoverySnapshot.captured_at.desc())
        .all()
    )
    return [
        {
            "id": s.id,
            "side": s.side,
            "raw_metadata": s.raw_metadata,
            "capabilities": s.capabilities,
            "captured_at": s.captured_at,
        }
        for s in snaps
    ]


@router.post("/mappings")
def run_automapper(migration_id: str, db: Session = Depends(get_db)) -> dict:
    """Run Step 3 AutoMapper + CompatibilityEngine across all tables, views & code objects."""
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    snap = (
        db.query(DiscoverySnapshot)
        .filter(DiscoverySnapshot.migration_id == migration_id, DiscoverySnapshot.side == "source")
        .order_by(DiscoverySnapshot.captured_at.desc())
        .first()
    )
    if snap is None:
        raise NotFoundError("Run discovery before running AutoMapper.")

    objects = CompatibilityEngine().analyze(migration, snap.raw_metadata, db)
    tables = [o for o in objects if o.object_type == "table"]
    return {
        "migration_id": migration_id,
        "status": migration.status,
        "total_mapped": len(objects),
        "tables_mapped": len(tables),
    }


def _human_bytes(num: int) -> str:
    val = float(num)
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if val < 1024 or unit == "TB":
            return f"{val:.1f} {unit}" if unit != "B" else f"{int(val)} B"
        val /= 1024
    return f"{num} B"


def _size_class(size_bytes: int) -> str:
    if size_bytes >= 10 * 1024**3:
        return "VERY_LARGE"
    if size_bytes >= 1024**3:
        return "LARGE"
    if size_bytes >= 100 * 1024**2:
        return "MEDIUM"
    return "SMALL"


@router.get("/mappings")
def list_mappings(
    migration_id: str,
    object_type: str | None = None,
    status: str | None = None,
    db: Session = Depends(get_db),
) -> list[dict]:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    q = db.query(CanonicalObject).filter(CanonicalObject.migration_id == migration_id)
    if object_type:
        q = q.filter(CanonicalObject.object_type == object_type.lower())
    if status:
        q = q.filter(CanonicalObject.compatibility_status == status)
    objs = q.all()
    return [
        {
            "id": o.id,
            "object_type": o.object_type,
            "source_fqn": o.source_fqn,
            "target_fqn": o.target_fqn,
            "row_count": o.source_schema.get("row_count", 0) if o.object_type == "table" else None,
            "size_bytes": int(o.source_schema.get("size_bytes", 0)) if o.object_type == "table" else None,
            "size_human": _human_bytes(int(o.source_schema.get("size_bytes", 0))) if o.object_type == "table" else None,
            "size_class": _size_class(int(o.source_schema.get("size_bytes", 0))) if o.object_type == "table" else None,
            "target_schema": o.target_schema,
            "compatibility_status": o.compatibility_status,
            "warnings": o.warnings,
            "translated_sql": o.translated_sql,
            "dependencies": o.dependencies,
            "excluded": o.excluded,
        }
        for o in objs
    ]


@router.patch("/mappings/{object_id}")
def override_mapping(
    migration_id: str,
    object_id: str,
    payload: CanonicalObjectOverrideRequest,
    db: Session = Depends(get_db),
) -> dict:
    obj = (
        db.query(CanonicalObject)
        .filter(CanonicalObject.id == object_id, CanonicalObject.migration_id == migration_id)
        .first()
    )
    if obj is None:
        raise NotFoundError(f"Mapped object '{object_id}' not found for migration '{migration_id}'.")

    updates = payload.model_dump(exclude_unset=True)
    if "target_schema" in updates and isinstance(updates["target_schema"], dict):
        for col in updates["target_schema"].get("columns", []):
            is_unsupported = (
                (col.get("compatibility_status") or "").upper() == "UNSUPPORTED"
                or not col.get("target_type")
            )
            is_accepted = bool(col.get("accepted")) or (col.get("review_status") or "").upper() == "ACCEPTED"
            if is_unsupported and not col.get("excluded") and is_accepted:
                raise ValidationError(
                    f"Column '{col.get('name')}' ({col.get('source_type', 'unknown')}) has no supported target type; exclude it instead."
                )

    for field, value in updates.items():
        setattr(obj, field, value)
    db.commit()
    db.refresh(obj)
    return {
        "id": obj.id,
        "target_fqn": obj.target_fqn,
        "target_schema": obj.target_schema,
        "compatibility_status": obj.compatibility_status,
        "excluded": obj.excluded,
    }


@router.get("/dependency-graph")
def get_dependency_graph(migration_id: str, db: Session = Depends(get_db)) -> dict:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    canonical = db.query(CanonicalObject).filter(CanonicalObject.migration_id == migration_id).all()
    snap = (
        db.query(DiscoverySnapshot)
        .filter(DiscoverySnapshot.migration_id == migration_id, DiscoverySnapshot.side == "source")
        .order_by(DiscoverySnapshot.captured_at.desc())
        .first()
    )
    if snap is not None and snap.raw_metadata:
        return build_dependency_graph_from_discovery(migration_id, snap.raw_metadata, canonical)
    return build_dependency_graph(migration_id, canonical)
