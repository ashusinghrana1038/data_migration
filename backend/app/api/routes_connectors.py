"""Connector connection CRUD, backend .env secret defaults, and live connection testing."""

from __future__ import annotations

from datetime import datetime, timezone
import os
from typing import Any

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from backend.app.adapters.base import get_cloud_adapters
from backend.app.api.schemas import (
    ConnectorCreateRequest,
    ConnectorResponse,
    ConnectorUpdateRequest,
)
from backend.app.config import get_settings
from backend.app.connectors.registry import get_connector_registry
from backend.app.core.exceptions import ConflictError, NotFoundError
from backend.app.core.security import (
    ALLOWED_SECRET_PREFIXES,
    ENCRYPTED_SECRET_PREFIX,
    SENSITIVE_KEYS,
    protect_config_secrets,
    redact_config,
)
from backend.app.db.models import ConnectorConnection
from backend.app.db.session import get_db

router = APIRouter(prefix="/connectors", tags=["Connectors"])


def _secret_meta(config: dict[str, Any]) -> tuple[bool, str]:
    for key, value in config.items():
        if key.lower() in SENSITIVE_KEYS and isinstance(value, str) and value:
            if value.startswith("env:"):
                return True, "env"
            if value.startswith("kv:"):
                return True, "kv"
            if value.startswith("sm:"):
                return True, "sm"
            if value.startswith(ENCRYPTED_SECRET_PREFIX):
                return True, "stored"
            return True, "stored"
    return False, "none"


def _to_response(conn: ConnectorConnection) -> ConnectorResponse:
    has_secret, secret_mode = _secret_meta(conn.config or {})
    return ConnectorResponse(
        id=conn.id,
        name=conn.name,
        connector_type=conn.connector_type,
        role=conn.role,
        cloud_target=conn.cloud_target,
        config=redact_config(conn.config or {}),
        source_origin=conn.source_origin,
        has_secret=has_secret,
        secret_mode=secret_mode,
        last_status=conn.last_status,
        last_error=conn.last_error,
        last_tested_at=conn.last_tested_at,
        created_at=conn.created_at,
        updated_at=conn.updated_at,
    )


def _is_env_ref_populated(ref: str) -> bool:
    if not ref or not ref.startswith("env:"):
        return False
    var_name = ref[len("env:") :].strip()
    return bool(os.environ.get(var_name))


def _build_env_defaults() -> dict[str, dict[str, Any]]:
    settings = get_settings()
    sf_config = {
        "account": settings.snowflake_account,
        "user": settings.snowflake_user,
        "warehouse": settings.snowflake_warehouse,
        "role": settings.snowflake_role,
        "database": settings.snowflake_database,
        "password": settings.snowflake_password_ref,
    }
    dbx_config = {
        "host": settings.databricks_host,
        "catalog": settings.databricks_catalog,
        "sql_warehouse_id": settings.databricks_sql_warehouse_id,
        "token": settings.databricks_token_ref,
    }
    return {
        "snowflake": {
            "connector_type": "snowflake",
            "role": "source",
            "cloud_target": settings.default_cloud,
            "suggested_name": "snowflake-env-default",
            "configured": bool(settings.snowflake_account or settings.snowflake_user),
            "secret_configured": _is_env_ref_populated(settings.snowflake_password_ref),
            "config": {k: v for k, v in sf_config.items() if v},
        },
        "databricks": {
            "connector_type": "databricks",
            "role": "destination",
            "cloud_target": settings.default_cloud,
            "suggested_name": "databricks-env-default",
            "configured": bool(settings.databricks_host),
            "secret_configured": _is_env_ref_populated(settings.databricks_token_ref),
            "config": {k: v for k, v in dbx_config.items() if v},
        },
    }


def seed_env_connectors_if_empty(db: Session) -> list[ConnectorConnection]:
    """Seed default Snowflake & Databricks connectors from .env if the connectors table is empty."""
    existing_count = db.query(ConnectorConnection).count()
    if existing_count > 0:
        return []
    return _upsert_env_connectors(db)


def _upsert_env_connectors(db: Session) -> list[ConnectorConnection]:
    env_defaults = _build_env_defaults()
    saved: list[ConnectorConnection] = []
    for entry in env_defaults.values():
        if not entry["configured"]:
            continue
        name = entry["suggested_name"]
        existing = db.query(ConnectorConnection).filter(ConnectorConnection.name == name).first()
        protected_cfg = protect_config_secrets(entry["config"], existing.config if existing else None)
        if existing is None:
            conn = ConnectorConnection(
                name=name,
                connector_type=entry["connector_type"],
                role=entry["role"],
                cloud_target=entry["cloud_target"],
                config=protected_cfg,
                source_origin="env",
            )
            db.add(conn)
            saved.append(conn)
        elif existing.source_origin == "env":
            existing.config = protected_cfg
            existing.cloud_target = entry["cloud_target"]
            saved.append(existing)
    if saved:
        db.commit()
        for conn in saved:
            db.refresh(conn)
    return saved


@router.get("/env-secrets")
def get_env_secrets() -> dict[str, Any]:
    """Expose non-plaintext connection defaults and secret references configured in backend .env."""
    settings = get_settings()
    return {
        "cloud_target": settings.default_cloud,
        "allowed_secret_prefixes": list(ALLOWED_SECRET_PREFIXES),
        "connectors": _build_env_defaults(),
    }


@router.post("/sync-env", response_model=list[ConnectorResponse])
def sync_env_connectors(db: Session = Depends(get_db)) -> list[ConnectorResponse]:
    """Import or refresh default Snowflake and Databricks connectors from backend .env."""
    _upsert_env_connectors(db)
    rows = db.query(ConnectorConnection).order_by(ConnectorConnection.name.asc()).all()
    return [_to_response(r) for r in rows]


@router.get("", response_model=list[ConnectorResponse])
def list_connectors(
    connector_type: str | None = Query(default=None),
    role: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[ConnectorResponse]:
    query = db.query(ConnectorConnection)
    if connector_type:
        query = query.filter(ConnectorConnection.connector_type == connector_type.lower().strip())
    if role:
        role_val = role.lower().strip()
        query = query.filter(ConnectorConnection.role.in_([role_val, "both"]))
    rows = query.order_by(ConnectorConnection.name.asc()).all()
    return [_to_response(r) for r in rows]


@router.get("/{connector_id}", response_model=ConnectorResponse)
def get_connector(connector_id: str, db: Session = Depends(get_db)) -> ConnectorResponse:
    conn = db.get(ConnectorConnection, connector_id)
    if conn is None:
        raise NotFoundError(f"Connector '{connector_id}' not found.")
    return _to_response(conn)


@router.post("", response_model=ConnectorResponse, status_code=status.HTTP_201_CREATED)
def create_connector(
    payload: ConnectorCreateRequest, db: Session = Depends(get_db)
) -> ConnectorResponse:
    name = payload.name.strip()
    existing = db.query(ConnectorConnection).filter(ConnectorConnection.name == name).first()
    if existing is not None:
        raise ConflictError(f"A connector named '{name}' already exists.")

    protected_cfg = protect_config_secrets(payload.config)
    conn = ConnectorConnection(
        name=name,
        connector_type=payload.connector_type.lower().strip(),
        role=payload.role,
        cloud_target=payload.cloud_target,
        config=protected_cfg,
        source_origin=payload.source_origin,
    )
    db.add(conn)
    db.commit()
    db.refresh(conn)
    return _to_response(conn)


@router.patch("/{connector_id}", response_model=ConnectorResponse)
def update_connector(
    connector_id: str, payload: ConnectorUpdateRequest, db: Session = Depends(get_db)
) -> ConnectorResponse:
    conn = db.get(ConnectorConnection, connector_id)
    if conn is None:
        raise NotFoundError(f"Connector '{connector_id}' not found.")

    updates = payload.model_dump(exclude_unset=True)
    if "name" in updates and updates["name"] is not None:
        next_name = updates["name"].strip()
        dup = (
            db.query(ConnectorConnection)
            .filter(ConnectorConnection.name == next_name, ConnectorConnection.id != connector_id)
            .first()
        )
        if dup is not None:
            raise ConflictError(f"A connector named '{next_name}' already exists.")
        conn.name = next_name

    if "connector_type" in updates and updates["connector_type"] is not None:
        conn.connector_type = updates["connector_type"].lower().strip()
    if "role" in updates and updates["role"] is not None:
        conn.role = updates["role"]
    if "cloud_target" in updates and updates["cloud_target"] is not None:
        conn.cloud_target = updates["cloud_target"]
    if "config" in updates and updates["config"] is not None:
        conn.config = protect_config_secrets(updates["config"], existing_config=conn.config)

    db.commit()
    db.refresh(conn)
    return _to_response(conn)


@router.delete("/{connector_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_connector(connector_id: str, db: Session = Depends(get_db)) -> None:
    conn = db.get(ConnectorConnection, connector_id)
    if conn is None:
        raise NotFoundError(f"Connector '{connector_id}' not found.")
    db.delete(conn)
    db.commit()


@router.post("/{connector_id}/test")
def test_connector(connector_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    conn = db.get(ConnectorConnection, connector_id)
    if conn is None:
        raise NotFoundError(f"Connector '{connector_id}' not found.")

    registry = get_connector_registry()
    registered = registry.list_registered()
    adapters = get_cloud_adapters(conn.cloud_target)
    ctype = conn.connector_type.lower()

    instance = None
    try:
        if conn.role in {"source", "both"} and ctype in registered["sources"]:
            instance = registry.get_source(ctype)
        elif conn.role in {"destination", "both"} and ctype in registered["destinations"]:
            instance = registry.get_destination(ctype)
        elif ctype in registered["sources"]:
            instance = registry.get_source(ctype)
        elif ctype in registered["destinations"]:
            instance = registry.get_destination(ctype)
        else:
            raise ValueError(f"No live driver registered yet for '{ctype}'.")

        instance.connect(conn.config, adapters.secrets)
        caps = instance.get_capabilities()
        conn.last_status = "connected"
        conn.last_error = None
        conn.last_tested_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(conn)
        return {
            "ok": True,
            "status": "connected",
            "system": caps.system_name,
            "message": f"Connected to {caps.system_name} ({conn.name}).",
            "connector": _to_response(conn).model_dump(mode="json"),
        }
    except Exception as exc:
        conn.last_status = "failed"
        conn.last_error = str(exc)
        conn.last_tested_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(conn)
        return {
            "ok": False,
            "status": "failed",
            "system": ctype,
            "message": str(exc),
            "connector": _to_response(conn).model_dump(mode="json"),
        }
    finally:
        if instance is not None and hasattr(instance, "close"):
            try:
                instance.close()
            except Exception:
                pass


@router.get("/{connector_id}/databases")
def list_connector_databases(connector_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    """List available databases (Snowflake) or catalogs (Databricks) for a saved connector."""
    conn = db.get(ConnectorConnection, connector_id)
    if conn is None:
        raise NotFoundError(f"Connector '{connector_id}' not found.")

    registry = get_connector_registry()
    adapters = get_cloud_adapters(conn.cloud_target)
    ctype = conn.connector_type.lower()
    instance = None
    try:
        if ctype == "snowflake":
            instance = registry.get_source("snowflake")
            instance.connect(conn.config, adapters.secrets)
            with instance._conn.cursor() as cur:
                cur.execute("SHOW DATABASES")
                names = sorted({str(r[1]) for r in cur.fetchall() if r and len(r) > 1 and r[1]})
            return {"databases": names, "default": conn.config.get("database", "")}
        if ctype == "databricks":
            instance = registry.get_source("databricks")
            instance.connect(conn.config, adapters.secrets)
            _, rows = instance._execute_sql("SHOW CATALOGS")
            names = sorted({str(r[0]) for r in rows if r and r[0]})
            return {"databases": names, "default": conn.config.get("catalog", "")}
        return {"databases": [], "default": ""}
    finally:
        if instance is not None and hasattr(instance, "close"):
            try:
                instance.close()
            except Exception:
                pass


@router.get("/{connector_id}/schemas")
def list_connector_schemas(
    connector_id: str,
    database: str = Query(..., min_length=1),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """List available schemas inside a database (Snowflake) or catalog (Databricks)."""
    conn = db.get(ConnectorConnection, connector_id)
    if conn is None:
        raise NotFoundError(f"Connector '{connector_id}' not found.")

    registry = get_connector_registry()
    adapters = get_cloud_adapters(conn.cloud_target)
    ctype = conn.connector_type.lower()
    instance = None
    try:
        if ctype == "snowflake":
            instance = registry.get_source("snowflake")
            instance.connect(conn.config, adapters.secrets)
            with instance._conn.cursor() as cur:
                cur.execute(f"SHOW SCHEMAS IN DATABASE {database}")
                names = sorted(
                    {
                        str(r[1])
                        for r in cur.fetchall()
                        if r and len(r) > 1 and r[1] and str(r[1]).upper() != "INFORMATION_SCHEMA"
                    }
                )
            return {"schemas": names, "default": conn.config.get("schema", "")}
        if ctype == "databricks":
            instance = registry.get_source("databricks")
            instance.connect(conn.config, adapters.secrets)
            _, rows = instance._execute_sql(f"SHOW SCHEMAS IN `{database}`")
            names = sorted(
                {
                    str(r[0])
                    for r in rows
                    if r and r[0] and str(r[0]).lower() != "information_schema"
                }
            )
            return {"schemas": names, "default": conn.config.get("schema", "")}
        return {"schemas": [], "default": ""}
    finally:
        if instance is not None and hasattr(instance, "close"):
            try:
                instance.close()
            except Exception:
                pass
