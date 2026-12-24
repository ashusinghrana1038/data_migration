"""SQLGlot-based Databricks -> Snowflake SQL dialect translator."""

from __future__ import annotations

import sqlglot
from sqlglot import exp
from sqlglot.errors import ErrorLevel, ParseError


def translate_databricks_to_snowflake(sql: str) -> tuple[str, list[str]]:
    """Translate Databricks SQL to Snowflake SQL, returning (translated_sql, warnings)."""
    text = (sql or "").strip()
    if not text:
        return "", []

    # Procedural scripting blocks (BEGIN ... DECLARE ... END) are not supported by SQLGlot's query parser
    upper = text.upper()
    if upper.startswith("BEGIN") or ("DECLARE " in upper and "BEGIN" in upper):
        return text, []

    warnings: list[str] = []
    try:
        trees = sqlglot.parse(text, read="databricks", error_level=ErrorLevel.RAISE)
    except ParseError as exc:
        return text, [f"SQLGlot parse warning (kept original SQL): {exc}"]

    translated_parts: list[str] = []
    for tree in trees:
        if tree is None:
            continue
        anon_funcs = sorted({n.name.upper() for n in tree.find_all(exp.Anonymous)})
        if anon_funcs:
            warnings.append(
                f"Unrecognized functions passed through (verify in Snowflake): {', '.join(anon_funcs)}"
            )
        translated_parts.append(
            tree.sql(dialect="snowflake", pretty=True, unsupported_level=ErrorLevel.WARN)
        )
    return ";\n".join(translated_parts), warnings


def to_spark_cast_type(snowflake_type: str) -> str:
    """Convert a Snowflake target type into a valid Spark SQL cast type for staging."""
    t = (snowflake_type or "").strip().upper()
    if (
        t in {"VARCHAR", "CHAR", "TEXT", "STRING", "VARIANT", "OBJECT", "ARRAY", "GEOGRAPHY", "GEOMETRY", "VECTOR"}
        or t.startswith(("VARCHAR(", "CHAR(", "VECTOR("))
    ):
        return "string"
    if t in {"NUMBER", "NUMERIC", "INTEGER", "INT"}:
        return "bigint"
    if t.startswith("NUMBER("):
        return "decimal(" + t[len("NUMBER(") :]
    if t.startswith("TIMESTAMP"):
        return "timestamp"
    if t == "FLOAT":
        return "double"
    return snowflake_type
