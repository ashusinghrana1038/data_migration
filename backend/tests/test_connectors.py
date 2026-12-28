"""Tests for ConnectorRegistry, capabilities, SQL builders, and secret reference security."""

from __future__ import annotations

import pytest

from backend.app.connectors.databricks.metadata_queries import create_schema_sql, create_table_sql
from backend.app.connectors.registry import get_connector_registry
from backend.app.connectors.snowflake.metadata_queries import list_tables_sql
from backend.app.core.exceptions import ConfigurationError, ValidationError
from backend.app.core.security import redact_config, validate_secret_references


def test_connector_registry_has_snowflake_and_databricks() -> None:
    registry = get_connector_registry()
    registered = registry.list_registered()
    assert "snowflake" in registered["sources"]
    assert "databricks" in registered["destinations"]

    with pytest.raises(ConfigurationError):
        registry.get_source("nonexistent_db")


def test_secret_references_reject_plaintext() -> None:
    with pytest.raises(ValidationError):
        validate_secret_references({"account": "acc", "password": "plaintext_password"})

    validate_secret_references({"account": "acc", "password": "env:SNOWFLAKE_PASSWORD"})
    redacted = redact_config({"account": "acc", "password": "raw"})
    assert redacted["password"] == "***REDACTED***"


def test_encrypt_and_protect_config_secrets() -> None:
    from backend.app.core.security import protect_config_secrets, resolve_secret_reference

    protected = protect_config_secrets({"account": "acc", "password": "my-raw-password"})
    assert protected["password"].startswith("enc:")
    assert redact_config(protected)["password"] == "***REDACTED***"
    assert resolve_secret_reference(protected["password"]) == "my-raw-password"

    preserved = protect_config_secrets(
        {"account": "acc", "password": "***REDACTED***"},
        existing_config=protected,
    )
    assert preserved["password"] == protected["password"]

    env_kept = protect_config_secrets({"account": "acc", "password": "env:SNOWFLAKE_PASSWORD"})
    assert env_kept["password"] == "env:SNOWFLAKE_PASSWORD"


def test_system_sql_builders() -> None:
    sf_sql = list_tables_sql("SALES_DB", "PUBLIC")
    assert "SALES_DB.INFORMATION_SCHEMA.TABLES" in sf_sql
    assert "TABLE_SCHEMA = 'PUBLIC'" in sf_sql

    dbx_schema = create_schema_sql("main", "public")
    assert dbx_schema == "CREATE SCHEMA IF NOT EXISTS `main`.`public`"

    dbx_tbl = create_table_sql(
        "main.public.orders",
        [{"name": "id", "target_type": "DECIMAL(38,0)", "nullable": False}],
    )
    assert "USING DELTA" in dbx_tbl
    assert "`id` DECIMAL(38,0) NOT NULL" in dbx_tbl


def test_connectors_crud_env_secrets_and_migration_binding(test_client) -> None:
    # 1. Env secrets endpoint exposes defaults & secret references without raw secret values
    env_resp = test_client.get("/api/v1/connectors/env-secrets")
    assert env_resp.status_code == 200
    env_data = env_resp.json()
    assert "snowflake" in env_data["connectors"]
    assert "databricks" in env_data["connectors"]
    assert env_data["connectors"]["snowflake"]["config"]["password"].startswith("env:")
    assert env_data["connectors"]["databricks"]["config"]["token"].startswith("env:")

    # 2. Create a named Snowflake connector with plaintext password (encrypted at rest, redacted in response)
    sf_create = test_client.post(
        "/api/v1/connectors",
        json={
            "name": "sf-analytics-prod",
            "connector_type": "snowflake",
            "role": "source",
            "cloud_target": "azure",
            "config": {
                "account": "acc123.us-east-1",
                "user": "svc_mig",
                "warehouse": "COMPUTE_WH",
                "role": "SYSADMIN",
                "database": "SALES_DB",
                "password": "super-secret-password",
            },
        },
    )
    assert sf_create.status_code == 201
    sf_conn = sf_create.json()
    assert sf_conn["name"] == "sf-analytics-prod"
    assert sf_conn["config"]["password"] == "***REDACTED***"
    assert sf_conn["has_secret"] is True
    assert sf_conn["secret_mode"] == "stored"

    # Duplicate connector name rejected
    dup_resp = test_client.post(
        "/api/v1/connectors",
        json={
            "name": "sf-analytics-prod",
            "connector_type": "snowflake",
            "role": "source",
            "config": {"account": "other"},
        },
    )
    assert dup_resp.status_code == 409

    # 3. Create a Databricks connector using env: secret reference
    dbx_create = test_client.post(
        "/api/v1/connectors",
        json={
            "name": "dbx-unity-dev",
            "connector_type": "databricks",
            "role": "destination",
            "cloud_target": "azure",
            "config": {
                "host": "https://adb-123.azuredatabricks.net",
                "catalog": "main",
                "sql_warehouse_id": "wh-123",
                "token": "env:DATABRICKS_TOKEN",
            },
        },
    )
    assert dbx_create.status_code == 201
    dbx_conn = dbx_create.json()
    assert dbx_conn["config"]["token"] == "env:DATABRICKS_TOKEN"
    assert dbx_conn["secret_mode"] == "env"

    # 4. Update Snowflake connector keeping existing secret when password is blank/redacted
    sf_patch = test_client.patch(
        f"/api/v1/connectors/{sf_conn['id']}",
        json={
            "config": {
                "account": "acc123.us-east-1",
                "user": "svc_mig_v2",
                "warehouse": "XL_WH",
                "role": "SYSADMIN",
                "database": "SALES_DB",
                "password": "***REDACTED***",
            }
        },
    )
    assert sf_patch.status_code == 200
    assert sf_patch.json()["config"]["user"] == "svc_mig_v2"
    assert sf_patch.json()["has_secret"] is True

    # 5. List connectors
    list_resp = test_client.get("/api/v1/connectors")
    assert list_resp.status_code == 200
    names = [c["name"] for c in list_resp.json()]
    assert "sf-analytics-prod" in names
    assert "dbx-unity-dev" in names

    # 6. Create migration directly referencing the saved connectors by ID
    mig_resp = test_client.post(
        "/api/v1/migrations",
        json={
            "name": "SF_to_DBX_via_saved_connectors",
            "source_type": "snowflake",
            "destination_type": "databricks",
            "source_connection_id": sf_conn["id"],
            "destination_connection_id": dbx_conn["id"],
            "scope": {"database": "SALES_DB", "schemas": ["PUBLIC"], "tables": []},
            "cloud_target": "azure",
        },
    )
    assert mig_resp.status_code == 201
    mig = mig_resp.json()
    assert mig["source_connection_id"] == sf_conn["id"]
    assert mig["destination_connection_id"] == dbx_conn["id"]
    assert mig["source_config"]["user"] == "svc_mig_v2"
    assert mig["source_config"]["password"] == "***REDACTED***"
    assert mig["destination_config"]["host"] == "https://adb-123.azuredatabricks.net"
    assert mig["destination_config"]["token"] == "env:DATABRICKS_TOKEN"

    # 7. Delete connector
    del_resp = test_client.delete(f"/api/v1/connectors/{dbx_conn['id']}")
    assert del_resp.status_code == 204


def test_connector_live_test_endpoint(test_client, monkeypatch) -> None:
    from backend.app.connectors.registry import ConnectorRegistry
    from backend.tests.conftest import FakeDestinationConnector, FakeSourceConnector

    fake_reg = ConnectorRegistry()
    fake_reg.register_source("snowflake", FakeSourceConnector)
    fake_reg.register_destination("databricks", FakeDestinationConnector)
    monkeypatch.setattr("backend.app.api.routes_connectors.get_connector_registry", lambda: fake_reg)

    created = test_client.post(
        "/api/v1/connectors",
        json={
            "name": "sf-testable",
            "connector_type": "snowflake",
            "role": "source",
            "cloud_target": "azure",
            "config": {"account": "acc", "user": "usr", "password": "secret-value"},
        },
    )
    assert created.status_code == 201
    cid = created.json()["id"]

    test_resp = test_client.post(f"/api/v1/connectors/{cid}/test")
    assert test_resp.status_code == 200
    body = test_resp.json()
    assert body["ok"] is True
    assert body["status"] == "connected"
    assert body["connector"]["last_status"] == "connected"
    assert body["connector"]["last_tested_at"] is not None

    # Individual source & destination connector test endpoints (saved + manual)
    src_resp = test_client.post(
        "/api/v1/connectors/source/test",
        json={"connection_id": cid, "cloud_target": "azure", "config": {}},
    )
    assert src_resp.status_code == 200
    assert src_resp.json()["ok"] is True
    assert src_resp.json()["side"] == "source"
    assert src_resp.json()["status"] == "connected"

    dst_resp = test_client.post(
        "/api/v1/connectors/destination/test",
        json={
            "connector_type": "databricks",
            "cloud_target": "azure",
            "config": {"host": "https://dbx.example.net", "token": "env:DATABRICKS_TOKEN"},
        },
    )
    assert dst_resp.status_code == 200
    assert dst_resp.json()["ok"] is True
    assert dst_resp.json()["side"] == "destination"
    assert dst_resp.json()["status"] == "connected"
