"""SQLGlot-based Snowflake -> Databricks SQL dialect translator."""

from __future__ import annotations

import sqlglot
from sqlglot import exp
from sqlglot.errors import ErrorLevel, ParseError


def translate_snowflake_to_databricks(sql: str) -> tuple[str, list[str]]:
    """Translate Snowflake SQL to Databricks SQL, returning (translated_sql, warnings)."""
    text = (sql or "").strip()
    if not text:
        return "", []

    warnings: list[str] = []
    try:
        trees = sqlglot.parse(text, read="snowflake", error_level=ErrorLevel.RAISE)
    except ParseError as exc:
        return text, [f"SQLGlot parse warning (kept original SQL): {exc}"]

    translated_parts: list[str] = []
    for tree in trees:
        if tree is None:
            continue
        anon_funcs = sorted({n.name.upper() for n in tree.find_all(exp.Anonymous)})
        if anon_funcs:
            warnings.append(
                f"Unrecognized functions passed through (verify in Databricks): {', '.join(anon_funcs)}"
            )
        translated_parts.append(
            tree.sql(dialect="databricks", pretty=True, unsupported_level=ErrorLevel.WARN)
        )
    return ";\n".join(translated_parts), warnings
