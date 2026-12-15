"""Step 1: Migration Configuration endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from backend.app.api.schemas import (
    MigrationCreateRequest,
    MigrationResponse,
    MigrationUpdateRequest,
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
        template_id=m.template_id,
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
        template_id=payload.template_id,
        source_connection_id=payload.source_connection_id,
        destination_connection_id=payload.destination_connection_id,
        status=MigrationStatus.CREATED.value,
        current_step=1,
    )
    db.add(migration)
    db.commit()
    db.refresh(migration)

    return _to_response(migration)


@router.get("", response_model=list[MigrationResponse])
def list_migrations(db: Session = Depends(get_db)) -> list[MigrationResponse]:
    rows = db.query(Migration).order_by(Migration.created_at.desc()).all()
    return [_to_response(r) for r in rows]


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
