from __future__ import annotations

from backend.app.pathways.databricks_to_snowflake.object_converters import convert_databricks_object


def test_function_expression_generates_snowflake_create_function_ddl() -> None:
    converted = convert_databricks_object(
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
        "target_database",
        {},
    )

    assert converted["target_fqn"] == "TARGET_DATABASE.SOURCE_SCHEMA.FN_CLEAN_EMAIL"
    assert len(converted["statements"]) == 1
    statement = converted["statements"][0]
    assert statement.startswith(
        'CREATE OR REPLACE FUNCTION "TARGET_DATABASE"."SOURCE_SCHEMA"."FN_CLEAN_EMAIL"'
    )
    assert "RETURNS STRING LANGUAGE SQL AS $$" in statement
    assert "LOWER(TRIM(email))" in statement


def test_procedure_body_generates_snowflake_create_procedure_ddl() -> None:
    converted = convert_databricks_object(
        {
            "object_type": "procedure",
            "fqn": "source_catalog.source_schema.sp_count_orders",
            "source_sql": "BEGIN SELECT COUNT(*) FROM source_catalog.source_schema.orders; END",
            "raw": {
                "body": "BEGIN SELECT COUNT(*) FROM source_catalog.source_schema.orders; END",
                "argument_signature": "(CUST_ID BIGINT)",
            },
        },
        "target_database",
        {"SOURCE_CATALOG.SOURCE_SCHEMA.ORDERS": "TARGET_DATABASE.SOURCE_SCHEMA.ORDERS"},
    )

    assert converted["target_fqn"] == "TARGET_DATABASE.SOURCE_SCHEMA.SP_COUNT_ORDERS"
    statement = converted["statements"][0]
    assert statement.startswith(
        'CREATE OR REPLACE PROCEDURE "TARGET_DATABASE"."SOURCE_SCHEMA"."SP_COUNT_ORDERS"'
    )
    assert "RETURNS VARIANT LANGUAGE SQL AS $$" in statement
    assert "TARGET_DATABASE.SOURCE_SCHEMA.ORDERS" in statement


def test_snowflake_procedure_moves_declaration_and_converts_assignment() -> None:
    converted = convert_databricks_object(
        {
            "object_type": "procedure",
            "fqn": "source_catalog.source_schema.sp_count_customer_orders",
            "source_sql": (
                "BEGIN\n"
                "DECLARE CNT DECIMAL(38,0);\n"
                "SET CNT = (SELECT COUNT(*) FROM source_catalog.source_schema.orders "
                "WHERE CUSTOMER_ID = CUST_ID);\n"
                "SELECT CNT;\n"
                "END"
            ),
            "raw": {
                "body": (
                    "BEGIN\n"
                    "DECLARE CNT DECIMAL(38,0);\n"
                    "SET CNT = (SELECT COUNT(*) FROM source_catalog.source_schema.orders "
                    "WHERE CUSTOMER_ID = CUST_ID);\n"
                    "SELECT CNT;\n"
                    "END"
                ),
                "argument_signature": "(CUST_ID DECIMAL)",
            },
        },
        "target_database",
        {"SOURCE_CATALOG.SOURCE_SCHEMA.ORDERS": "TARGET_DATABASE.SOURCE_SCHEMA.ORDERS"},
    )

    statement = converted["statements"][0]
    assert "DECLARE\n  CNT DECIMAL(38,0);\nBEGIN" in statement
    assert "CNT := (SELECT COUNT(*)" in statement
    assert "RETURN CNT;" in statement
    assert statement.rstrip().endswith("END;\n$$")
    assert statement.count("END") == 1
    assert "SET CNT =" not in statement
