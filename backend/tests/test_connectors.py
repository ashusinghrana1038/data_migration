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
