"""Databricks -> Snowflake code object compatibility and DDL converters."""

from __future__ import annotations

from typing import Any

from backend.app.pathways.databricks_to_snowflake.dialect import translate_databricks_to_snowflake


def convert_databricks_object(
    obj: dict[str, Any],
    target_database: str,
    table_fqn_map: dict[str, str],
) -> dict[str, Any]:
    """Convert a Databricks metadata object (view, function, procedure, etc.) to Snowflake."""
    obj_type = str(obj.get("object_type", "")).lower()
    source_fqn = str(obj.get("source_fqn", ""))
    parts = source_fqn.split(".")
    schema = parts[1].upper() if len(parts) >= 2 else "PUBLIC"
    name = parts[-1].upper() if parts else source_fqn.upper()
    target_fqn = f"{target_database.upper()}.{schema}.{name}"

    raw_sql = str(obj.get("definition_sql") or obj.get("translated_sql") or "").strip()
    if obj_type == "view" and raw_sql:
        translated, warnings = translate_databricks_to_snowflake(raw_sql)
        return {
            "target_fqn": target_fqn,
            "translated_sql": translated,
            "compatibility_status": "CONVERTED" if warnings else "EXACT",
            "warnings": warnings,
            "statements": [f'CREATE OR REPLACE VIEW "{target_database.upper()}"."{schema}"."{name}" AS\n{translated}'],
        }

    if obj_type in {"function", "procedure"} and raw_sql:
        translated, warnings = translate_databricks_to_snowflake(raw_sql)
        return {
            "target_fqn": target_fqn,
            "translated_sql": translated,
            "compatibility_status": "UNSUPPORTED" if not translated else "CONVERTED",
            "warnings": warnings,
            "statements": [],
        }

    return {
        "target_fqn": target_fqn,
        "translated_sql": "",
        "compatibility_status": "UNSUPPORTED",
        "warnings": [f"Object type '{obj_type}' requires manual review in Snowflake."],
        "statements": [],
    }
