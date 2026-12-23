"""Snowflake capability profile."""

from __future__ import annotations

from backend.app.connectors.base import ConnectorCapabilities

SNOWFLAKE_CAPABILITIES = ConnectorCapabilities(
    system_name="snowflake",
    dialect="snowflake",
    supports_bulk_unload=True,
    supports_bulk_load=True,
    supports_partitioned_read=True,
    supports_cdc=True,
    supports_views=True,
    supports_constraints=True,
    bulk_mechanism="COPY INTO",
    supported_types=[
        "NUMBER",
        "DECIMAL",
        "NUMERIC",
        "INT",
        "INTEGER",
        "BIGINT",
        "SMALLINT",
        "TINYINT",
        "FLOAT",
        "DOUBLE",
        "VARCHAR",
        "STRING",
        "TEXT",
        "CHAR",
        "BOOLEAN",
        "DATE",
        "TIME",
        "TIMESTAMP",
        "TIMESTAMP_NTZ",
        "TIMESTAMP_LTZ",
        "TIMESTAMP_TZ",
        "BINARY",
        "VARIANT",
        "OBJECT",
        "ARRAY",
        "GEOGRAPHY",
        "GEOMETRY",
        "VECTOR",
        "REAL",
    ],
    limits={
        "max_varchar_bytes": 16777216,
        "max_number_precision": 38,
        "copy_into_max_file_size_mb": 250,
    },
)
