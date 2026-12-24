from __future__ import annotations

from backend.app.pathways.databricks_to_databricks.object_converters import (
    convert_databricks_same_platform_object,
)


def test_function_body_is_wrapped_in_create_function_statement() -> None:
    converted = convert_databricks_same_platform_object(
        {
            "object_type": "function",
            "fqn": "source_catalog.source_schema.fn_clean_email",
            "source_sql": "LOWER(TRIM(email))",
            "raw": {
                "body": "LOWER(TRIM(email))",
                "argument_signature": "(EMAIL STRING)",
                "data_type": "STRING",
            },
        },
        "target_catalog",
        {},
    )

    assert converted["target_fqn"] == "target_catalog.source_schema.fn_clean_email"
    assert converted["statements"] == [
        "CREATE OR REPLACE FUNCTION target_catalog.source_schema.fn_clean_email(EMAIL STRING) "
        "RETURNS STRING RETURN LOWER(TRIM(email))"
    ]


def test_procedure_body_is_wrapped_with_signature_and_table_references_rewritten() -> None:
    converted = convert_databricks_same_platform_object(
        {
            "object_type": "procedure",
            "fqn": "source_catalog.source_schema.sp_count_customer_orders",
            "source_sql": "BEGIN SELECT COUNT(*) FROM source_catalog.source_schema.orders; END",
            "raw": {
                "body": "BEGIN SELECT COUNT(*) FROM source_catalog.source_schema.orders; END",
                "argument_signature": "(CUST_ID BIGINT)",
            },
        },
        "target_catalog",
        {"SOURCE_CATALOG.SOURCE_SCHEMA.ORDERS": "target_catalog.target_schema.orders"},
    )

    statement = converted["statements"][0]
    assert statement.startswith(
        "CREATE OR REPLACE PROCEDURE target_catalog.source_schema.sp_count_customer_orders(CUST_ID BIGINT)"
    )
    assert "LANGUAGE SQL SQL SECURITY INVOKER AS BEGIN" in statement
    assert "target_catalog.target_schema.orders" in statement


def test_long_type_is_supported_for_databricks_to_databricks_mapping() -> None:
    from backend.app.connectors.databricks.capabilities import DATABRICKS_CAPABILITIES

    assert "LONG" in DATABRICKS_CAPABILITIES.supported_types
