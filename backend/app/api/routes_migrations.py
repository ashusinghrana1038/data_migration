"""Step 1: Migration Configuration endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from backend.app.api.schemas import (
    MigrationCreateRequest,
    MigrationResponse,
    MigrationUpdateRequest,
    PaginatedMigrationsResponse,
)
from backend.app.config import get_settings
from backend.app.core.exceptions import ConflictError, NotFoundError
from backend.app.core.security import SENSITIVE_KEYS, redact_config, validate_secret_references
from backend.app.db.models import ConnectorConnection, Migration, MigrationStatus
from backend.app.db.session import get_db

router = APIRouter(prefix="/migrations", tags=["Migrations"])


def _apply_connection_defaults(system_type: str, config: dict) -> dict:
    """Fill omitted connection fields from Settings defaults when available."""
    settings = get_settings()
    merged = dict(config)
    sys_key = system_type.lower()
    defaults: dict[str, object] = {}
    if sys_key == "snowflake":
        defaults = {
            "account": settings.snowflake_account,
            "user": settings.snowflake_user,
            "warehouse": settings.snowflake_warehouse,
            "role": settings.snowflake_role,
            "database": settings.snowflake_database,
            "password": settings.snowflake_password_ref,
        }
    elif sys_key == "databricks":
        defaults = {
            "host": settings.databricks_host,
            "token": settings.databricks_token_ref,
            "catalog": settings.databricks_catalog,
            "sql_warehouse_id": settings.databricks_sql_warehouse_id,
        }
    for k, v in defaults.items():
        if not merged.get(k) and v:
            merged[k] = v
    return merged


def _merge_saved_connection_config(
    saved_config: dict, override_config: dict
) -> dict:
    """Merge a saved connector's config with per-migration overrides (ignoring redacted placeholders)."""
    merged = dict(saved_config or {})
    for key, val in (override_config or {}).items():
        if val is None or val == "":
            continue
        if key.lower() in SENSITIVE_KEYS and val == "***REDACTED***":
            continue
        merged[key] = val
    return merged


def _to_response(m: Migration) -> MigrationResponse:
    return MigrationResponse(
        id=m.id,
        name=m.name,
        source_type=m.source_type,
        destination_type=m.destination_type,
        source_config=redact_config(m.source_config),
        destination_config=redact_config(m.destination_config),
        scope=m.scope,
        migration_type=m.migration_type,
        migrate_schema=m.migrate_schema,
        migrate_data=m.migrate_data,
        cloud_target=m.cloud_target,
        source_connection_id=m.source_connection_id,
        destination_connection_id=m.destination_connection_id,
        status=m.status,
        current_step=m.current_step,
        error_message=m.error_message,
        created_at=m.created_at,
        updated_at=m.updated_at,
    )


@router.post("", response_model=MigrationResponse, status_code=status.HTTP_201_CREATED)
def create_migration(payload: MigrationCreateRequest, db: Session = Depends(get_db)) -> MigrationResponse:
    source_type = payload.source_type.lower()
    destination_type = payload.destination_type.lower()

    if payload.source_connection_id:
        src_conn = db.get(ConnectorConnection, payload.source_connection_id)
        if src_conn is None:
            raise NotFoundError(f"Source connector '{payload.source_connection_id}' not found.")
        source_type = src_conn.connector_type.lower()
        src_cfg = _merge_saved_connection_config(src_conn.config, payload.source_config)
        validate_secret_references(src_cfg, allow_encrypted=True)
    else:
        src_cfg = _apply_connection_defaults(source_type, payload.source_config)
        validate_secret_references(src_cfg)

    if payload.destination_connection_id:
        dst_conn = db.get(ConnectorConnection, payload.destination_connection_id)
        if dst_conn is None:
            raise NotFoundError(
                f"Destination connector '{payload.destination_connection_id}' not found."
            )
        destination_type = dst_conn.connector_type.lower()
        dst_cfg = _merge_saved_connection_config(dst_conn.config, payload.destination_config)
        validate_secret_references(dst_cfg, allow_encrypted=True)
    else:
        dst_cfg = _apply_connection_defaults(destination_type, payload.destination_config)
        validate_secret_references(dst_cfg)

    migration = Migration(
        name=payload.name,
        source_type=source_type,
        destination_type=destination_type,
        source_config=src_cfg,
        destination_config=dst_cfg,
        scope=payload.scope,
        migration_type=payload.migration_type,
        migrate_schema=payload.migrate_schema,
        migrate_data=payload.migrate_data,
        cloud_target=payload.cloud_target,
        source_connection_id=payload.source_connection_id,
        destination_connection_id=payload.destination_connection_id,
        status=MigrationStatus.CREATED.value,
        current_step=1,
    )
    db.add(migration)
    db.commit()
    db.refresh(migration)

    return _to_response(migration)


@router.get("", response_model=list[MigrationResponse] | PaginatedMigrationsResponse)
def list_migrations(
    page: int | None = Query(default=None, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    status_filter: str | None = Query(default=None, alias="status"),
    pathway: str | None = Query(default=None),
    search: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[MigrationResponse] | PaginatedMigrationsResponse:
    order_clauses = (
        func.coalesce(Migration.updated_at, Migration.created_at).desc(),
        Migration.created_at.desc(),
    )

    if page is None:
        rows = db.query(Migration).order_by(*order_clauses).all()
        return [_to_response(r) for r in rows]

    status_rows = db.query(Migration.status, func.count(Migration.id)).group_by(Migration.status).all()
    status_counts = {str(st or "").upper(): int(cnt) for st, cnt in status_rows}
    counts = {
        "All": sum(status_counts.values()),
        "Running": status_counts.get("RUNNING", 0) + status_counts.get("VALIDATING", 0),
        "Needs approval": status_counts.get("PLANNING", 0),
        "Failed": status_counts.get("FAILED", 0) + status_counts.get("CANCELLED", 0),
        "Completed": status_counts.get("COMPLETED", 0),
    }

    pathway_rows = (
        db.query(Migration.source_type, Migration.destination_type)
        .distinct()
        .order_by(Migration.source_type.asc(), Migration.destination_type.asc())
        .all()
    )
    pathways = [f"{src}->{dst}" for src, dst in pathway_rows]

    query = db.query(Migration)

    if status_filter and status_filter != "All":
        if status_filter == "Running":
            query = query.filter(Migration.status.in_(["RUNNING", "VALIDATING"]))
        elif status_filter == "Needs approval":
            query = query.filter(Migration.status == "PLANNING")
        elif status_filter == "Failed":
            query = query.filter(Migration.status.in_(["FAILED", "CANCELLED"]))
        elif status_filter == "Completed":
            query = query.filter(Migration.status == "COMPLETED")
        else:
            query = query.filter(func.upper(Migration.status) == status_filter.strip().upper())

    if pathway and pathway != "All pathways":
        normalized_pathway = pathway.replace("→", "->")
        if "->" in normalized_pathway:
            src_part, dst_part = [p.strip().lower() for p in normalized_pathway.split("->", 1)]
            if src_part and dst_part:
                query = query.filter(
                    func.lower(Migration.source_type) == src_part,
                    func.lower(Migration.destination_type) == dst_part,
                )

    if search and search.strip():
        term = f"%{search.strip().lower()}%"
        query = query.filter(
            or_(
                func.lower(Migration.id).like(term),
                func.lower(Migration.name).like(term),
                func.lower(Migration.source_type).like(term),
                func.lower(Migration.destination_type).like(term),
            )
        )

    total = query.count()
    total_pages = max(1, (total + page_size - 1) // page_size)
    effective_page = min(page, total_pages)

    rows = (
        query.order_by(*order_clauses)
        .offset((effective_page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return PaginatedMigrationsResponse(
        items=[_to_response(r) for r in rows],
        total=total,
        page=effective_page,
        page_size=page_size,
        total_pages=total_pages,
        counts=counts,
        pathways=pathways,
    )


@router.get("/{migration_id}", response_model=MigrationResponse)
def get_migration(migration_id: str, db: Session = Depends(get_db)) -> MigrationResponse:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    return _to_response(migration)


@router.patch("/{migration_id}", response_model=MigrationResponse)
def update_migration(
    migration_id: str, payload: MigrationUpdateRequest, db: Session = Depends(get_db)
) -> MigrationResponse:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    if migration.status in {
        MigrationStatus.APPROVED.value,
        MigrationStatus.RUNNING.value,
        MigrationStatus.VALIDATING.value,
        MigrationStatus.COMPLETED.value,
    }:
        raise ConflictError(f"Cannot modify migration in '{migration.status}' status.")

    updates = payload.model_dump(exclude_unset=True)
    if updates.get("source_connection_id"):
        src_conn = db.get(ConnectorConnection, updates["source_connection_id"])
        if src_conn is None:
            raise NotFoundError(f"Source connector '{updates['source_connection_id']}' not found.")
        migration.source_type = src_conn.connector_type.lower()
        updates["source_config"] = _merge_saved_connection_config(
            src_conn.config, updates.get("source_config") or {}
        )
    elif "source_config" in updates and updates["source_config"] is not None:
        updates["source_config"] = _merge_saved_connection_config(
            migration.source_config, updates["source_config"]
        )
        validate_secret_references(updates["source_config"], allow_encrypted=True)

    if updates.get("destination_connection_id"):
        dst_conn = db.get(ConnectorConnection, updates["destination_connection_id"])
        if dst_conn is None:
            raise NotFoundError(
                f"Destination connector '{updates['destination_connection_id']}' not found."
            )
        migration.destination_type = dst_conn.connector_type.lower()
        updates["destination_config"] = _merge_saved_connection_config(
            dst_conn.config, updates.get("destination_config") or {}
        )
    elif "destination_config" in updates and updates["destination_config"] is not None:
        updates["destination_config"] = _merge_saved_connection_config(
            migration.destination_config, updates["destination_config"]
        )
        validate_secret_references(updates["destination_config"], allow_encrypted=True)

    for field, value in updates.items():
        setattr(migration, field, value)

    db.commit()
    db.refresh(migration)
    return _to_response(migration)


@router.delete("/{migration_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_migration(migration_id: str, db: Session = Depends(get_db)) -> None:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    if migration.status in {MigrationStatus.RUNNING.value, MigrationStatus.VALIDATING.value}:
        raise ConflictError("Cannot delete an actively running migration.")
    db.delete(migration)
    db.commit()
