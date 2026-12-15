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
from backend.app.core.security import redact_config, validate_secret_references
from backend.app.db.models import Migration, MigrationStatus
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
        status=m.status,
        current_step=m.current_step,
        error_message=m.error_message,
        created_at=m.created_at,
        updated_at=m.updated_at,
    )


@router.post("", response_model=MigrationResponse, status_code=status.HTTP_201_CREATED)
def create_migration(payload: MigrationCreateRequest, db: Session = Depends(get_db)) -> MigrationResponse:
    src_cfg = _apply_connection_defaults(payload.source_type, payload.source_config)
    dst_cfg = _apply_connection_defaults(payload.destination_type, payload.destination_config)
    validate_secret_references(src_cfg)
    validate_secret_references(dst_cfg)

    migration = Migration(
        name=payload.name,
        source_type=payload.source_type.lower(),
        destination_type=payload.destination_type.lower(),
        source_config=src_cfg,
        destination_config=dst_cfg,
        scope=payload.scope,
        migration_type=payload.migration_type,
        migrate_schema=payload.migrate_schema,
        migrate_data=payload.migrate_data,
        cloud_target=payload.cloud_target,
        template_id=payload.template_id,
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
    if "source_config" in updates and updates["source_config"] is not None:
        validate_secret_references(updates["source_config"])
    if "destination_config" in updates and updates["destination_config"] is not None:
        validate_secret_references(updates["destination_config"])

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
