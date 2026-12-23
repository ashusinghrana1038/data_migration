"""Snowflake target DDL and COPY INTO / MERGE SQL builders."""

from __future__ import annotations

from typing import Any


def create_schema_sql(database: str, schema: str) -> str:
    return f'CREATE SCHEMA IF NOT EXISTS "{database.upper()}"."{schema.upper()}"'


def create_table_sql(target_fqn: str, columns: list[dict[str, Any]]) -> str:
    parts = target_fqn.split(".")
    quoted_fqn = ".".join(f'"{p.upper()}"' for p in parts)
    col_defs: list[str] = []
    for c in columns:
        name = str(c.get("name", "")).upper()
        dtype = str(c.get("target_type") or c.get("data_type") or "VARCHAR").upper()
        if dtype == "STRING":
            dtype = "VARCHAR"
        elif dtype == "INT":
            dtype = "INTEGER"
        elif dtype in {"LONG", "BIGINT"}:
            dtype = "NUMBER(38,0)"
        elif dtype == "DOUBLE":
            dtype = "FLOAT"
        elif dtype == "VECTOR":
            dtype = "VECTOR(FLOAT, 3)"
        nullable = "" if c.get("nullable", True) else " NOT NULL"
        col_defs.append(f'    "{name}" {dtype}{nullable}')
    body = ",\n".join(col_defs)
    return f"CREATE TABLE IF NOT EXISTS {quoted_fqn} (\n{body}\n)"


def build_copy_into_snowflake_sql(
    target_fqn: str,
    stage_path: str,
    table_columns: list[tuple[str, str]] | None = None,
) -> str:
    """Build Snowflake COPY INTO statement from an internal/external Parquet stage."""
    parts = target_fqn.split(".")
    quoted_fqn = ".".join(f'"{p.upper()}"' for p in parts)

    needs_json_parse = bool(
        table_columns
        and any(
            dt.upper().startswith(("OBJECT", "ARRAY", "VARIANT", "VECTOR"))
            for _, dt in table_columns
        )
    )
    if needs_json_parse and table_columns:
        col_list = ", ".join(f'"{name.upper()}"' for name, _ in table_columns)
        select_exprs = []
        for name, dt in table_columns:
            dt_up = dt.upper()
            src_ref = f'$1:{name.lower()}'
            if dt_up.startswith("OBJECT"):
                select_exprs.append(f"TRY_PARSE_JSON({src_ref})::OBJECT")
            elif dt_up.startswith("ARRAY"):
                select_exprs.append(f"TRY_PARSE_JSON({src_ref})::ARRAY")
            elif dt_up.startswith("VARIANT"):
                select_exprs.append(f"TRY_PARSE_JSON({src_ref})")
            elif dt_up.startswith("VECTOR"):
                select_exprs.append(f"TRY_PARSE_JSON({src_ref})::{dt_up}")
            else:
                select_exprs.append(src_ref)
        select_sql = ", ".join(select_exprs)
        return (
            f"COPY INTO {quoted_fqn} ({col_list})\n"
            f"FROM (SELECT {select_sql} FROM {stage_path})\n"
            f"FILE_FORMAT = (TYPE = PARQUET)"
        )

    return (
        f"COPY INTO {quoted_fqn}\n"
        f"FROM {stage_path}\n"
        f"FILE_FORMAT = (TYPE = PARQUET)\n"
        f"MATCH_BY_COLUMN_NAME = CASE_INSENSITIVE"
    )
