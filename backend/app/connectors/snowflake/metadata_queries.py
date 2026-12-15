"""Snowflake catalog and metadata SQL queries."""

from __future__ import annotations


def list_tables_sql(database: str, schema: str | None = None) -> str:
    where_schema = f" AND TABLE_SCHEMA = '{schema.upper()}'" if schema else ""
    return (
        f"SELECT TABLE_CATALOG, TABLE_SCHEMA, TABLE_NAME, ROW_COUNT, BYTES "
        f"FROM {database}.INFORMATION_SCHEMA.TABLES "
        f"WHERE TABLE_TYPE = 'BASE TABLE' AND TABLE_SCHEMA != 'INFORMATION_SCHEMA'"
        f"{where_schema} ORDER BY TABLE_SCHEMA, TABLE_NAME"
    )


def list_columns_sql(database: str, schema: str | None = None) -> str:
    where_schema = f" AND TABLE_SCHEMA = '{schema.upper()}'" if schema else ""
    return (
        f"SELECT TABLE_SCHEMA, TABLE_NAME, COLUMN_NAME, DATA_TYPE, IS_NULLABLE, "
        f"COLUMN_DEFAULT, NUMERIC_PRECISION, NUMERIC_SCALE, COMMENT "
        f"FROM {database}.INFORMATION_SCHEMA.COLUMNS "
        f"WHERE TABLE_SCHEMA != 'INFORMATION_SCHEMA'{where_schema} "
        f"ORDER BY TABLE_SCHEMA, TABLE_NAME, ORDINAL_POSITION"
    )


def list_views_sql(database: str, schema: str | None = None) -> str:
    where_schema = f" AND TABLE_SCHEMA = '{schema.upper()}'" if schema else ""
    return (
        f"SELECT TABLE_CATALOG, TABLE_SCHEMA, TABLE_NAME, VIEW_DEFINITION "
        f"FROM {database}.INFORMATION_SCHEMA.VIEWS "
        f"WHERE TABLE_SCHEMA != 'INFORMATION_SCHEMA'{where_schema} "
        f"ORDER BY TABLE_SCHEMA, TABLE_NAME"
    )


def show_primary_keys_sql(database: str, schema: str | None = None) -> str:
    target = f"{database}.{schema}" if schema else database
    return f"SHOW PRIMARY KEYS IN {target}"


def show_imported_keys_sql(database: str, schema: str | None = None) -> str:
    target = f"{database}.{schema}" if schema else database
    return f"SHOW IMPORTED KEYS IN {target}"


def show_objects_sql(object_plural: str, database: str, schema: str | None = None) -> str:
    """Build SHOW <OBJECT_TYPE> IN <database>[.<schema>] query."""
    target = f"{database}.{schema}" if schema else database
    return f"SHOW {object_plural} IN {target}"


def list_functions_sql(database: str, schema: str | None = None) -> str:
    where_schema = f" AND FUNCTION_SCHEMA = '{schema.upper()}'" if schema else ""
    return (
        f"SELECT FUNCTION_SCHEMA, FUNCTION_NAME, ARGUMENT_SIGNATURE, DATA_TYPE, "
        f"FUNCTION_LANGUAGE, FUNCTION_DEFINITION "
        f"FROM {database}.INFORMATION_SCHEMA.FUNCTIONS "
        f"WHERE FUNCTION_SCHEMA != 'INFORMATION_SCHEMA'{where_schema} "
        f"ORDER BY FUNCTION_SCHEMA, FUNCTION_NAME"
    )


def list_procedures_sql(database: str, schema: str | None = None) -> str:
    where_schema = f" AND PROCEDURE_SCHEMA = '{schema.upper()}'" if schema else ""
    return (
        f"SELECT PROCEDURE_SCHEMA, PROCEDURE_NAME, ARGUMENT_SIGNATURE, DATA_TYPE, "
        f"PROCEDURE_LANGUAGE, PROCEDURE_DEFINITION "
        f"FROM {database}.INFORMATION_SCHEMA.PROCEDURES "
        f"WHERE PROCEDURE_SCHEMA != 'INFORMATION_SCHEMA'{where_schema} "
        f"ORDER BY PROCEDURE_SCHEMA, PROCEDURE_NAME"
    )
