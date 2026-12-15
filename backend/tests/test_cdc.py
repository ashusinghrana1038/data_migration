"""Tests for pluggable CDC service and checkpoint API."""

from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app.db.models import CanonicalObject, Migration
from backend.app.db.session import get_session_factory
from backend.app.engine.cdc.cdc_service import get_cdc_provider
from backend.app.engine.cdc.snowflake_cdc import SnowflakeCdcProvider


def test_cdc_provider_factory_returns_snowflake_provider() -> None:
    provider = get_cdc_provider("snowflake")
    assert isinstance(provider, SnowflakeCdcProvider)
    assert provider.provider_type == "watermark"


def test_cdc_status_api_returns_empty_list_initially(test_client: TestClient) -> None:
    factory = get_session_factory()
    with factory() as db:
        mig = Migration(
            id="mig-cdc-1",
            name="CDC Test",
            source_type="snowflake",
            destination_type="databricks",
            source_config={"account": "a", "user": "u", "password": "env:SNOWFLAKE_PASSWORD"},
            destination_config={"host": "https://dbx", "token": "env:DATABRICKS_TOKEN", "catalog": "main"},
            scope={"database": "DB", "schemas": ["APP"]},
            migration_type="incremental",
        )
        db.add(mig)
        db.add(
            CanonicalObject(
                migration_id="mig-cdc-1",
                object_type="table",
                source_fqn="DB.APP.ORDERS",
                target_fqn="main.db__app.orders",
                target_schema={"columns": [{"name": "ORDER_ID", "is_primary_key": True}, {"name": "UPDATED_AT", "source_type": "TIMESTAMP_NTZ"}]},
            )
        )
        db.commit()

    resp = test_client.get("/api/v1/migrations/mig-cdc-1/cdc/status")
    assert resp.status_code == 200
    assert resp.json() == []
