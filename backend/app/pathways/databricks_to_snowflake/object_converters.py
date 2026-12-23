"""Databricks -> Snowflake code object compatibility and DDL converters."""

from __future__ import annotations

import re
from typing import Any

from backend.app.pathways.databricks_to_snowflake.dialect import translate_databricks_to_snowflake


def convert_databricks_object(
    obj: dict[str, Any],
    target_database: str,
    table_fqn_map: dict[str, str],
) -> dict[str, Any]:
    """Convert a Databricks metadata object (view, function, procedure, constraints) to Snowflake."""
    obj_type = str(obj.get("object_type", "")).lower()
    source_fqn = str(
        obj.get("source_fqn")
        or obj.get("fqn")
        or ".".join(p for p in (obj.get("database"), obj.get("schema"), obj.get("name")) if p)
        or f"{obj_type}_{obj.get('table', 'unknown')}"
    )
    parts = source_fqn.split(".")
    schema = parts[1].upper() if len(parts) >= 2 else "PUBLIC"
    name = re.sub(r"\(.*\)$", "", parts[-1]).upper() if parts else source_fqn.upper()
    db_up = target_database.upper()
    target_fqn = f"{db_up}.{schema}.{name}"

    raw_sql = str(
        obj.get("source_sql")
        or obj.get("definition_sql")
        or obj.get("definition")
        or obj.get("ddl")
        or obj.get("translated_sql")
        or ""
    ).strip()

    if obj_type == "view" and raw_sql:
        translated, warnings = translate_databricks_to_snowflake(raw_sql)
        return {
            "source_fqn": source_fqn,
            "object_type": obj_type,
            "source_sql": raw_sql,
            "target_fqn": target_fqn,
            "translated_sql": translated,
            "status": "Converted" if warnings else "Exact",
            "compatibility_status": "Converted" if warnings else "Exact",
            "warnings": warnings,
            "statements": [f'CREATE OR REPLACE VIEW "{db_up}"."{schema}"."{name}" AS\n{translated}'],
        }

    if obj_type in {"function", "procedure"} and raw_sql:
        translated, warnings = translate_databricks_to_snowflake(raw_sql)
        return {
            "source_fqn": source_fqn,
            "object_type": obj_type,
            "source_sql": raw_sql,
            "target_fqn": target_fqn,
            "translated_sql": translated,
            "status": "Converted" if translated else "Unsupported",
            "compatibility_status": "Converted" if translated else "Unsupported",
            "warnings": warnings,
            "statements": [translated] if translated else [],
        }

    if obj_type in {"primary_key", "foreign_key"}:
        translated, warnings = translate_databricks_to_snowflake(raw_sql) if raw_sql else ("", [])
        return {
            "source_fqn": source_fqn,
            "object_type": obj_type,
            "source_sql": raw_sql,
            "target_fqn": target_fqn,
            "translated_sql": translated,
            "status": "Converted" if translated else "Exact",
            "compatibility_status": "Converted" if translated else "Exact",
            "warnings": warnings,
            "statements": [translated] if translated else [],
        }

    return {
        "source_fqn": source_fqn,
        "object_type": obj_type,
        "source_sql": raw_sql,
        "target_fqn": target_fqn,
        "translated_sql": "",
        "status": "Unsupported",
        "compatibility_status": "Unsupported",
        "warnings": [f"Object type '{obj_type}' requires manual review in Snowflake."],
        "statements": [],
    }
