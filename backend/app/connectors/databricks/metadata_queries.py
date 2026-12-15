"""Databricks Unity Catalog DDL & metadata SQL builders."""

from __future__ import annotations

from typing import Any


def create_schema_sql(catalog: str, schema: str) -> str:
    return f"CREATE SCHEMA IF NOT EXISTS `{catalog}`.`{schema}`"


def create_table_sql(target_fqn: str, columns: list[dict[str, Any]]) -> str:
    col_defs = []
    for col in columns:
        nullable = "" if col.get("nullable", True) else " NOT NULL"
        col_defs.append(f"`{col['name']}` {col['target_type']}{nullable}")
    cols_clause = ",\n  ".join(col_defs)
    return f"CREATE TABLE IF NOT EXISTS {target_fqn} (\n  {cols_clause}\n) USING DELTA"


def create_view_sql(target_fqn: str, select_sql: str) -> str:
    import re

    body = select_sql.strip().rstrip(";")
    m = re.match(r"^\s*CREATE\s+(?:OR\s+REPLACE\s+)?VIEW\s+[^\s(]+(?:\s*\([^)]*\))?\s+AS\s+(.+)$", body, re.I | re.S)
    if m:
        body = m.group(1).strip()
    return f"CREATE OR REPLACE VIEW {target_fqn} AS\n{body}"


def add_primary_key_sql(target_fqn: str, constraint_name: str, columns: list[str]) -> str:
    cols = ", ".join(f"`{c}`" for c in columns)
    return f"ALTER TABLE {target_fqn} ADD CONSTRAINT `{constraint_name}` PRIMARY KEY ({cols})"
