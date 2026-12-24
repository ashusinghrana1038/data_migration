"""Databricks -> Databricks object converters (same-platform pass-through with FQN rewrite)."""

from __future__ import annotations

import re
from typing import Any


def convert_databricks_same_platform_object(
    obj: dict[str, Any],
    target_catalog: str,
    table_fqn_map: dict[str, str],
) -> dict[str, Any]:
    obj_type = str(obj.get("object_type", "")).lower()
    source_fqn = str(
        obj.get("source_fqn")
        or obj.get("fqn")
        or ".".join(p for p in (obj.get("database"), obj.get("schema"), obj.get("name")) if p)
        or f"{obj_type}_{obj.get('table', 'unknown')}"
    )
    parts = source_fqn.split(".")
    schema = parts[1].lower() if len(parts) >= 2 else "default"
    name = re.sub(r"\(.*\)$", "", parts[-1]).lower() if parts else source_fqn.lower()
    target_fqn = f"{target_catalog}.{schema}.{name}"

    raw_sql = str(
        obj.get("source_sql")
        or obj.get("definition_sql")
        or obj.get("definition")
        or obj.get("ddl")
        or obj.get("translated_sql")
        or ""
    ).strip()
    rewritten = raw_sql
    if rewritten:
        for src_tbl, tgt_tbl in table_fqn_map.items():
            rewritten = re.sub(re.escape(src_tbl), tgt_tbl, rewritten, flags=re.IGNORECASE)

    raw = obj.get("raw") or {}
    argument_signature = str(raw.get("argument_signature") or "()").strip()
    return_type = str(raw.get("data_type") or "").strip()

    if obj_type == "view" and rewritten:
        return {
            "source_fqn": source_fqn,
            "object_type": obj_type,
            "source_sql": raw_sql,
            "target_fqn": target_fqn,
            "translated_sql": rewritten,
            "status": "Exact",
            "compatibility_status": "Exact",
            "warnings": [],
            "statements": [f"CREATE OR REPLACE VIEW {target_fqn} AS\n{rewritten}"],
        }

    if obj_type in {"function", "procedure", "primary_key", "foreign_key"}:
        if obj_type == "function" and rewritten:
            if re.match(r"^\s*CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\b", rewritten, re.I):
                statement = re.sub(
                    r"^(\s*CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+)\S+",
                    rf"\g<1>{target_fqn}",
                    rewritten,
                    count=1,
                    flags=re.I,
                )
            elif return_type:
                statement = (
                    f"CREATE OR REPLACE FUNCTION {target_fqn}{argument_signature} "
                    f"RETURNS {return_type} RETURN {rewritten.rstrip(';')}"
                )
            else:
                statement = ""
            return {
                "source_fqn": source_fqn,
                "object_type": obj_type,
                "source_sql": raw_sql,
                "target_fqn": target_fqn,
                "translated_sql": rewritten,
                "status": "Exact" if statement else "Unsupported",
                "compatibility_status": "Exact" if statement else "Unsupported",
                "warnings": [] if statement else ["Function return type is missing; cannot generate CREATE FUNCTION DDL."],
                "statements": [statement] if statement else [],
            }
        if obj_type == "procedure" and rewritten:
            if re.match(r"^\s*CREATE\s+(?:OR\s+REPLACE\s+)?PROCEDURE\b", rewritten, re.I):
                statement = re.sub(
                    r"^(\s*CREATE\s+(?:OR\s+REPLACE\s+)?PROCEDURE\s+)\S+",
                    rf"\g<1>{target_fqn}",
                    rewritten,
                    count=1,
                    flags=re.I,
                )
            else:
                body = rewritten.rstrip("; \n\t")
                if not re.match(r"^\s*BEGIN\b", body, re.I):
                    body = f"BEGIN\n{body};\nEND"
                statement = (
                    f"CREATE OR REPLACE PROCEDURE {target_fqn}{argument_signature} "
                    f"LANGUAGE SQL SQL SECURITY INVOKER AS {body}"
                )
            return {
                "source_fqn": source_fqn,
                "object_type": obj_type,
                "source_sql": raw_sql,
                "target_fqn": target_fqn,
                "translated_sql": rewritten,
                "status": "Exact",
                "compatibility_status": "Exact",
                "warnings": [],
                "statements": [statement],
            }
        return {
            "source_fqn": source_fqn,
            "object_type": obj_type,
            "source_sql": raw_sql,
            "target_fqn": target_fqn,
            "translated_sql": rewritten,
            "status": "Exact",
            "compatibility_status": "Exact",
            "warnings": [],
            "statements": [rewritten] if rewritten else [],
        }

    return {
        "source_fqn": source_fqn,
        "object_type": obj_type,
        "source_sql": raw_sql,
        "target_fqn": target_fqn,
        "translated_sql": rewritten,
        "status": "Unsupported",
        "compatibility_status": "Unsupported",
        "warnings": [f"Object type '{obj_type}' requires manual review."],
        "statements": [],
    }
