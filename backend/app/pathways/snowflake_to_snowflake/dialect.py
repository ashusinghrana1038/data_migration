"""Pass-through Snowflake -> Snowflake SQL dialect handler."""

from __future__ import annotations


def translate_snowflake_to_snowflake(sql: str) -> tuple[str, list[str]]:
    """Keep Snowflake SQL as-is for same-platform migrations."""
    return (sql or "").strip(), []
