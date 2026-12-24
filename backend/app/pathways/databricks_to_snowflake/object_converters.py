"""Databricks -> Snowflake code object compatibility and DDL converters."""

from __future__ import annotations

import re
from typing import Any

from backend.app.pathways.databricks_to_snowflake.dialect import translate_databricks_to_snowflake


def _rewrite_table_refs(sql: str, table_fqn_map: dict[str, str]) -> str:
    rewritten = sql
    for source_fqn, target_fqn in table_fqn_map.items():
        rewritten = re.sub(re.escape(source_fqn), target_fqn, rewritten, flags=re.IGNORECASE)
    return rewritten


def _translate_databricks_procedure_body(body: str) -> str:
    """Convert common Databricks SQL Scripting declarations/assignments to Snowflake syntax."""
    lines = body.strip().rstrip(";").splitlines()
    if not lines:
        return ""

    # Snowflake requires DECLARE variables before BEGIN; Databricks routines may place
    # DECLARE statements directly inside their BEGIN block.
    first = lines[0].strip()
    declarations: list[str] = []
    if re.match(r"^BEGIN\s*$", first, re.I):
        lines = lines[1:]
        while lines and re.match(r"^\s*DECLARE\b", lines[0], re.I):
            declaration = lines.pop(0).strip()
            if not declaration.endswith(";"):
                declaration += ";"
            declaration = re.sub(r"^DECLARE\s+", "", declaration, count=1, flags=re.I)
            declarations.append(declaration)

    body_text = "\n".join(lines).strip()
    body_text = re.sub(
        r"\bSET\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*",
        r"\1 := ",
        body_text,
        flags=re.I,
    )
    # Snowflake SQL procedures return their declared value; a final SELECT of a local
    # variable in the Databricks source is the corresponding scalar return here.
    body_text = re.sub(
        r"\bSELECT\s+([A-Za-z_][A-Za-z0-9_]*)\s*;(?=\s*END\b)",
        r"RETURN \1;",
        body_text,
        flags=re.I,
    )
    if not re.match(r"^\s*BEGIN\b", body_text, re.I):
        # The source body may already end with END after its original BEGIN was removed
        # to hoist declarations; discard that terminator before rebuilding the block.
        body_text = re.sub(r"\s*\bEND\s*;?\s*$", "", body_text, flags=re.I)
        body_text = f"BEGIN\n{body_text}\nEND"

    if declarations:
        body_text = f"DECLARE\n  " + "\n  ".join(declarations) + f"\n{body_text}"
    if not re.search(r"\bEND\s*;\s*$", body_text, re.I):
        body_text = re.sub(r"\bEND\s*$", "END;", body_text, flags=re.I)
    return body_text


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
    # Use the actual target schema from mapped tables (e.g. APP) instead of source schema (TEST_DATABASE__APP)
    target_schema = None
    if table_fqn_map:
        first_tgt = next(iter(table_fqn_map.values()), "")
        t_parts = first_tgt.split(".")
        if len(t_parts) >= 2:
            target_schema = t_parts[1].upper()
    schema = target_schema or (parts[1].upper() if len(parts) >= 2 else "PUBLIC")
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

    raw = obj.get("raw") or {}
    argument_signature = str(raw.get("argument_signature") or "()").strip()
    return_type = str(raw.get("data_type") or "").strip()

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

    if obj_type == "function" and raw_sql:
        translated, warnings = translate_databricks_to_snowflake(raw_sql)
        translated = _rewrite_table_refs(translated, table_fqn_map)
        if re.match(r"^\s*CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\b", translated, re.I):
            statement = re.sub(
                r"^(\s*CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+)\S+",
                rf'\g<1>"{db_up}"."{schema}"."{name}"',
                translated,
                count=1,
                flags=re.I,
            )
        elif return_type:
            quoted_fqn = f'"{db_up}"."{schema}"."{name}"'
            body = translated.rstrip("; \n\t")
            statement = (
                f"CREATE OR REPLACE FUNCTION {quoted_fqn}{argument_signature} "
                f"RETURNS {return_type} LANGUAGE SQL AS $$\n{body}\n$$"
            )
        else:
            statement = ""
        return {
            "source_fqn": source_fqn,
            "object_type": obj_type,
            "source_sql": raw_sql,
            "target_fqn": target_fqn,
            "translated_sql": translated,
            "status": "Converted" if statement else "Unsupported",
            "compatibility_status": "Converted" if statement else "Unsupported",
            "warnings": warnings if statement else [*warnings, "Function return type is missing; cannot generate CREATE FUNCTION DDL."],
            "statements": [statement] if statement else [],
        }

    if obj_type == "procedure" and raw_sql:
        translated, warnings = translate_databricks_to_snowflake(raw_sql)
        translated = _rewrite_table_refs(translated, table_fqn_map)
        if re.match(r"^\s*CREATE\s+(?:OR\s+REPLACE\s+)?PROCEDURE\b", translated, re.I):
            statement = re.sub(
                r"^(\s*CREATE\s+(?:OR\s+REPLACE\s+)?PROCEDURE\s+)\S+",
                rf'\g<1>"{db_up}"."{schema}"."{name}"',
                translated,
                count=1,
                flags=re.I,
            )
        else:
            quoted_fqn = f'"{db_up}"."{schema}"."{name}"'
            body = _translate_databricks_procedure_body(translated)
            statement = (
                f"CREATE OR REPLACE PROCEDURE {quoted_fqn}{argument_signature} "
                "RETURNS VARIANT LANGUAGE SQL AS $$\n"
                f"{body}\n$$"
            )
        return {
            "source_fqn": source_fqn,
            "object_type": obj_type,
            "source_sql": raw_sql,
            "target_fqn": target_fqn,
            "translated_sql": translated,
            "status": "Converted" if translated else "Unsupported",
            "compatibility_status": "Converted" if translated else "Unsupported",
            "warnings": warnings,
            "statements": [statement] if translated else [],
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
