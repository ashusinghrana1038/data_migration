"""Databricks Delta Lake & Unity Catalog capability profile."""

from __future__ import annotations

from backend.app.connectors.base import ConnectorCapabilities

DATABRICKS_CAPABILITIES = ConnectorCapabilities(
    system_name="databricks",
    dialect="databricks",
    supports_bulk_unload=True,
    supports_bulk_load=True,
    supports_partitioned_read=True,
    supports_cdc=True,
    supports_views=True,
    supports_constraints=True,  # Informational PK/FK in Unity Catalog
    bulk_mechanism="COPY INTO / Delta",
    supported_types=[
        "LONG",
        "BIGINT",
        "INT",
        "SMALLINT",
        "TINYINT",
        "DECIMAL",
        "DOUBLE",
        "FLOAT",
        "STRING",
        "BOOLEAN",
        "DATE",
        "TIMESTAMP",
        "TIMESTAMP_NTZ",
        "BINARY",
        "VARIANT",
        "ARRAY",
        "MAP",
        "STRUCT",
    ],
    limits={
        "max_decimal_precision": 38,
        "informational_constraints_only": True,
    },
)
