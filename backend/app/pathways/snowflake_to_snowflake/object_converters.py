"""Snowflake -> Snowflake object converters (same-platform DDL builder with FQN rewrite)."""

from __future__ import annotations

import re
from typing import Any


def convert_snowflake_same_platform_object(
    obj: dict[str, Any],
    target_database: str,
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
    schema = parts[1].upper() if len(parts) >= 2 else "PUBLIC"
    name = re.sub(r"\(.*\)$", "", parts[-1]).upper() if parts else source_fqn.upper()
    db_up = target_database.upper()
    target_fqn = f"{db_up}.{schema}.{name}"
    quoted_fqn = f'"{db_up}"."{schema}"."{name}"'
    raw = obj.get("raw") if isinstance(obj.get("raw"), dict) else {}

    def _rewrite(sql: str) -> str:
        out = sql
        for src_tbl, tgt_tbl in table_fqn_map.items():
            out = re.sub(re.escape(src_tbl), tgt_tbl, out, flags=re.IGNORECASE)
        return out

    raw_sql = str(
        obj.get("source_sql")
        or obj.get("definition_sql")
        or obj.get("definition")
        or obj.get("ddl")
        or obj.get("translated_sql")
        or ""
    ).strip()

    if obj_type == "view" and raw_sql:
        rewritten = _rewrite(raw_sql)
        return {
            "source_fqn": source_fqn,
            "object_type": obj_type,
            "source_sql": raw_sql,
            "target_fqn": target_fqn,
            "translated_sql": rewritten,
            "status": "Exact",
            "compatibility_status": "Exact",
            "warnings": [],
            "statements": [f"CREATE OR REPLACE VIEW {quoted_fqn} AS\n{rewritten}"],
        }

    if obj_type in {"function", "procedure"}:
        if raw_sql:
            stmt = _rewrite(raw_sql)
        else:
            arg_sig = str(raw.get("argument_signature") or "()").strip()
            if not arg_sig.startswith("("):
                arg_sig = f"({arg_sig})"
            # Strip return type suffix if Snowflake SHOW/INFORMATION_SCHEMA included it
            if " RETURN" in arg_sig.upper():
                arg_sig = arg_sig[: arg_sig.upper().find(" RETURN")].strip()
            ret_type = str(raw.get("data_type") or "VARCHAR").strip()
            lang = str(raw.get("language") or "SQL").strip().upper()
            body = _rewrite(str(raw.get("body") or "").strip())
            kw = "FUNCTION" if obj_type == "function" else "PROCEDURE"
            stmt = (
                f"CREATE OR REPLACE {kw} {quoted_fqn}{arg_sig}\n"
                f"RETURNS {ret_type}\n"
                f"LANGUAGE {lang}\n"
                f"AS\n$$\n{body}\n$$"
            ) if body else ""
        return {
            "source_fqn": source_fqn,
            "object_type": obj_type,
            "source_sql": raw_sql or stmt,
            "target_fqn": target_fqn,
            "translated_sql": stmt,
            "status": "Exact",
            "compatibility_status": "Exact",
            "warnings": [],
            "statements": [stmt] if stmt else [],
        }

    if obj_type == "sequence":
        if raw_sql:
            stmt = _rewrite(raw_sql)
        else:
            start = raw.get("next_value") or raw.get("start") or "1"
            step = raw.get("interval") or raw.get("increment") or "1"
            stmt = f"CREATE SEQUENCE IF NOT EXISTS {quoted_fqn} START = {start} INCREMENT = {step}"
        return {
            "source_fqn": source_fqn,
            "object_type": obj_type,
            "source_sql": raw_sql or stmt,
            "target_fqn": target_fqn,
            "translated_sql": stmt,
            "status": "Exact",
            "compatibility_status": "Exact",
            "warnings": [],
            "statements": [stmt],
        }

    if obj_type == "stage":
        if raw_sql:
            stmt = _rewrite(raw_sql)
        else:
            url = str(raw.get("url") or "").strip()
            stmt = (
                f"CREATE STAGE IF NOT EXISTS {quoted_fqn} URL = '{url}'"
                if url
                else f"CREATE STAGE IF NOT EXISTS {quoted_fqn}"
            )
        return {
            "source_fqn": source_fqn,
            "object_type": obj_type,
            "source_sql": raw_sql or stmt,
            "target_fqn": target_fqn,
            "translated_sql": stmt,
            "status": "Exact",
            "compatibility_status": "Exact",
            "warnings": [],
            "statements": [stmt],
        }

    if obj_type in {"primary_key", "foreign_key"}:
        stmts = [_rewrite(raw_sql)] if raw_sql else []
        return {
            "source_fqn": source_fqn,
            "object_type": obj_type,
            "source_sql": raw_sql,
            "target_fqn": target_fqn,
            "translated_sql": stmts[0] if stmts else "",
            "status": "Exact",
            "compatibility_status": "Exact",
            "warnings": [],
            "statements": stmts,
        }

    return {
        "source_fqn": source_fqn,
        "object_type": obj_type,
        "source_sql": raw_sql,
        "target_fqn": target_fqn,
        "translated_sql": raw_sql,
        "status": "Unsupported",
        "compatibility_status": "Unsupported",
        "warnings": [f"Object type '{obj_type}' requires manual review."],
        "statements": [],
    }
