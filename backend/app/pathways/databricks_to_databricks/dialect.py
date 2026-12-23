"""Pass-through Databricks -> Databricks SQL dialect handler."""

from __future__ import annotations


def translate_databricks_to_databricks(sql: str) -> tuple[str, list[str]]:
    """Keep Databricks SQL as-is for same-platform migrations."""
    return (sql or "").strip(), []
