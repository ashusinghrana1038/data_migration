"""Snowflake -> Databricks converters for functions, procedures, streams, tasks, policies, tags, sequences, and stages."""

from __future__ import annotations

import json
import re
from typing import Any

from backend.app.pathways.snowflake_to_databricks.dialect import translate_snowflake_to_databricks


def _target_fqn(source_fqn: str, target_catalog: str) -> str:
    parts = source_fqn.split(".")
    db = parts[0].lower() if len(parts) >= 3 else "default"
    sch = parts[1].lower() if len(parts) >= 2 else "public"
    name = re.sub(r"\(.*\)$", "", parts[-1]).lower()
    return f"{target_catalog}.{db}__{sch}.{name}"


def _quote_identifier(identifier: str) -> str:
    """Quote a Spark SQL identifier without changing its source casing."""
    return f"`{identifier.replace('`', '``')}`"


def _rewrite_table_refs(sql: str, table_fqn_map: dict[str, str]) -> str:
    out = sql
    for src, tgt in table_fqn_map.items():
        out = re.sub(re.escape(src), tgt, out, flags=re.IGNORECASE)
    return out


_TYPE_MAP = {
    "VARCHAR": "STRING",
    "STRING": "STRING",
    "TEXT": "STRING",
    "CHAR": "STRING",
    "NUMBER": "DECIMAL(38,0)",
    "DECIMAL": "DECIMAL(38,0)",
    "NUMERIC": "DECIMAL(38,0)",
    "INT": "INT",
    "INTEGER": "INT",
    "BIGINT": "BIGINT",
    "FLOAT": "DOUBLE",
    "DOUBLE": "DOUBLE",
    "BOOLEAN": "BOOLEAN",
    "DATE": "DATE",
    "TIMESTAMP": "TIMESTAMP_NTZ",
    "TIMESTAMP_NTZ": "TIMESTAMP_NTZ",
    "TIMESTAMP_TZ": "TIMESTAMP",
    "VARIANT": "VARIANT",
}


def _map_arg_signature(sig: str) -> str:
    inner = (sig or "").strip().strip("()")
    if not inner:
        return ""
    mapped_parts = []
    for part in inner.split(","):
        tokens = part.strip().split()
        if len(tokens) >= 2:
            arg_name = tokens[0].strip('"').lower()
            raw_type = tokens[1].upper().split("(")[0]
            mapped_type = _TYPE_MAP.get(raw_type, raw_type)
            mapped_parts.append(f"{arg_name} {mapped_type}")
    return ", ".join(mapped_parts)


def _map_simple_type(sf_type: str) -> str:
    base = (sf_type or "STRING").upper().strip().split("(")[0]
    return _TYPE_MAP.get(base, "STRING")


def convert_snowflake_object(
    obj: dict[str, Any],
    target_catalog: str,
    table_fqn_map: dict[str, str],
) -> dict[str, Any]:
    """Convert a discovered Snowflake code/governance object to Databricks."""
    obj_type = obj.get("object_type", "").lower()
    source_fqn = obj.get("fqn", "")
    raw = obj.get("raw", {})
    tgt_fqn = _target_fqn(source_fqn, target_catalog)

    if obj_type == "function":
        lang = (raw.get("language") or "SQL").upper()
        body = (raw.get("body") or "").strip()
        arg_sql = _map_arg_signature(raw.get("argument_signature", ""))
        ret_sql = _map_simple_type(raw.get("data_type", "STRING"))
        if lang == "SQL" and body and "CREATE " not in body.upper():
            translated, warns = translate_snowflake_to_databricks(body)
            translated = _rewrite_table_refs(translated, table_fqn_map)
            for part in [p.strip().split()[0] for p in arg_sql.split(",") if p.strip()]:
                translated = re.sub(rf"\b{re.escape(part)}\b", part.lower(), translated, flags=re.IGNORECASE)
            stmt = f"CREATE OR REPLACE FUNCTION {tgt_fqn}({arg_sql}) RETURNS {ret_sql} RETURN {translated}"
            return {
                "object_type": obj_type,
                "source_fqn": source_fqn,
                "target_fqn": tgt_fqn,
                "kind": "SQL",
                "source_sql": body,
                "statements": [stmt],
                "artifacts": {},
                "status": "Converted",
                "warnings": warns,
                "auto_apply": True,
            }
        if lang in {"SQL", "PYTHON"}:
            return {
                "object_type": obj_type,
                "source_fqn": source_fqn,
                "target_fqn": tgt_fqn,
                "kind": "SQL",
                "source_sql": body or raw.get("description"),
                "statements": [f"-- Review {lang} UDF {tgt_fqn}({arg_sql})\n-- Original:\n-- {body or raw.get('description', '')}"],
                "artifacts": {},
                "status": "Unsupported",
                "warnings": [f"{lang} UDF signature/body could not be auto-converted; manual setup required."],
                "auto_apply": False,
            }
        return {
            "object_type": obj_type,
            "source_fqn": source_fqn,
            "target_fqn": tgt_fqn,
            "kind": "NONE",
            "source_sql": body,
            "statements": [],
            "artifacts": {},
            "status": "Unsupported",
            "warnings": [f"{lang} UDF has no automatic Databricks equivalent; rewrite in Python/SQL."],
            "auto_apply": False,
        }

    if obj_type == "procedure":
        lang = (raw.get("language") or "SQL").upper()
        body = (raw.get("body") or "").strip()
        arg_sql = _map_arg_signature(raw.get("argument_signature", ""))
        if lang == "SQL":
            inner_body = body.rstrip("; \n\t")
            # Unwrap Snowflake DECLARE ... BEGIN ... END into a single Databricks BEGIN ... END block
            m_decl = re.match(r"^\s*DECLARE\b(.*?)\bBEGIN\b(.*)$", inner_body, re.I | re.S)
            if m_decl:
                raw_decls = [d.strip() for d in m_decl.group(1).split(";") if d.strip()]
                decls = "\n".join(f"DECLARE {d};" for d in raw_decls)
                stmts_part = re.sub(r"\bEND\s*;?\s*$", "", m_decl.group(2), flags=re.I).strip()
                inner_body = f"BEGIN\n{decls}\n{stmts_part}\nEND"
            elif re.match(r"^\s*BEGIN\b", inner_body, re.I):
                inner_body = re.sub(r"\bEND\s*;?\s*$", "END", inner_body, flags=re.I)
            else:
                inner_body = f"BEGIN\n{inner_body};\nEND"

            # Rewrite Snowflake Scripting quirks -> Databricks SQL Scripting
            inner_body = re.sub(r"\bNUMBER\s*\(", "DECIMAL(", inner_body, flags=re.I)
            inner_body = re.sub(r":([A-Za-z_][A-Za-z0-9_]*)", r"\1", inner_body)
            inner_body = re.sub(
                r"\bSELECT\s+(.+?)\s+INTO\s+([A-Za-z_][A-Za-z0-9_]*)\s+(FROM\b[^;]+);",
                r"SET \2 = (SELECT \1 \3);",
                inner_body,
                flags=re.I | re.S,
            )
            inner_body = re.sub(r"\bRETURN\s+([^;]+);", r"SELECT \1;", inner_body, flags=re.I)
            inner_body = _rewrite_table_refs(inner_body, table_fqn_map)

            stmt = (
                f"CREATE OR REPLACE PROCEDURE {tgt_fqn}({arg_sql})\n"
                f"LANGUAGE SQL SQL SECURITY INVOKER\nAS {inner_body}"
            )
            return {
                "object_type": obj_type,
                "source_fqn": source_fqn,
                "target_fqn": tgt_fqn,
                "kind": "SQL",
                "source_sql": body,
                "statements": [stmt],
                "artifacts": {},
                "status": "Converted",
                "warnings": [],
                "auto_apply": True,
            }
        notebook_src = (
            f"# Databricks notebook source\n"
            f"# Converted from Snowflake {lang} procedure: {source_fqn}\n"
            f"# Target catalog/schema: {target_catalog}\n\n"
            f"# Original {lang} body:\n"
            + "\n".join(f"# {line}" for line in body.splitlines())
        )
        return {
            "object_type": obj_type,
            "source_fqn": source_fqn,
            "target_fqn": tgt_fqn,
            "kind": "NOTEBOOK",
            "source_sql": body,
            "statements": [],
            "artifacts": {f"{tgt_fqn.replace('.', '_')}.py": notebook_src},
            "status": "Unsupported",
            "warnings": [f"{lang} procedure exported as Databricks Notebook draft (manual deployment)."],
            "auto_apply": False,
        }

    if obj_type == "primary_key":
        tbl_fqn = (raw.get("table_fqn") or "").upper()
        tgt_table = table_fqn_map.get(tbl_fqn, tbl_fqn.lower())
        col = str(raw.get("column") or "")
        cname = re.sub(r"[^a-zA-Z0-9_]", "_", (raw.get("constraint_name") or f"pk_{col}").lower())
        stmt = (
            f"ALTER TABLE {tgt_table} ADD CONSTRAINT {cname} PRIMARY KEY ({_quote_identifier(col)})"
            if tgt_table and col
            else ""
        )
        return {
            "object_type": obj_type,
            "source_fqn": source_fqn,
            "target_fqn": tgt_table,
            "kind": "SQL",
            "source_sql": None,
            "statements": [stmt] if stmt else [],
            "artifacts": {},
            "status": "Converted",
            "warnings": [],
            "auto_apply": True,
        }

    if obj_type == "foreign_key":
        tbl_fqn = (raw.get("table_fqn") or "").upper()
        ref_tbl = (raw.get("ref_table") or "").upper()
        tgt_table = table_fqn_map.get(tbl_fqn, tbl_fqn.lower())
        tgt_ref = table_fqn_map.get(ref_tbl, ref_tbl.lower())
        col = str(raw.get("column") or "")
        ref_col = str(raw.get("ref_column") or "")
        cname = re.sub(r"[^a-zA-Z0-9_]", "_", (raw.get("constraint_name") or f"fk_{col}").lower())
        stmt = (
            f"ALTER TABLE {tgt_table} ADD CONSTRAINT {cname} FOREIGN KEY ({_quote_identifier(col)}) "
            f"REFERENCES {tgt_ref}({_quote_identifier(ref_col)})"
            if tgt_table and tgt_ref and col and ref_col
            else ""
        )
        return {
            "object_type": obj_type,
            "source_fqn": source_fqn,
            "target_fqn": tgt_table,
            "kind": "SQL",
            "source_sql": None,
            "statements": [stmt] if stmt else [],
            "artifacts": {},
            "status": "Converted",
            "warnings": [],
            "auto_apply": True,
        }

    if obj_type == "stream":
        src_table = raw.get("table_name") or ""
        tgt_table = table_fqn_map.get(src_table.upper(), src_table.lower() or tgt_fqn)
        stmt = f"ALTER TABLE {tgt_table} SET TBLPROPERTIES ('delta.enableChangeDataFeed' = 'true')"
        return {
            "object_type": obj_type,
            "source_fqn": source_fqn,
            "target_fqn": tgt_table,
            "kind": "SQL",
            "source_sql": None,
            "statements": [stmt] if tgt_table else [],
            "artifacts": {},
            "status": "Converted",
            "warnings": ["Snowflake stream mapped to Delta Change Data Feed."],
            "auto_apply": True,
        }

    if obj_type in {"task", "pipe"}:
        job_spec = {
            "name": f"migrated-{tgt_fqn.replace('.', '-')}",
            "pause_status": "PAUSED",
            "source_object": source_fqn,
            "definition": raw.get("definition") or "",
        }
        return {
            "object_type": obj_type,
            "source_fqn": source_fqn,
            "target_fqn": tgt_fqn,
            "kind": "JOB",
            "source_sql": raw.get("definition"),
            "statements": [],
            "artifacts": {"job.json": json.dumps(job_spec, indent=2)},
            "status": "Unsupported",
            "warnings": [f"Snowflake {obj_type} converted to paused Databricks Job draft (manual import)."],
            "auto_apply": False,
        }

    if obj_type in {"masking_policy", "row_access_policy"}:
        return {
            "object_type": obj_type,
            "source_fqn": source_fqn,
            "target_fqn": tgt_fqn,
            "kind": "SQL",
            "source_sql": raw.get("body"),
            "statements": [],
            "artifacts": {},
            "status": "Unsupported",
            "warnings": [f"{obj_type} requires manual Unity Catalog SET MASK / SET ROW FILTER setup."],
            "auto_apply": False,
        }

    if obj_type == "tag":
        return {
            "object_type": obj_type,
            "source_fqn": source_fqn,
            "target_fqn": tgt_fqn,
            "kind": "SQL",
            "source_sql": None,
            "statements": [],
            "artifacts": {},
            "status": "Converted",
            "warnings": ["Unity Catalog tag ready for assignment."],
            "auto_apply": True,
        }

    if obj_type == "file_format":
        return {
            "object_type": obj_type,
            "source_fqn": source_fqn,
            "target_fqn": None,
            "kind": "NONE",
            "source_sql": None,
            "statements": [],
            "artifacts": {},
            "status": "SKIPPED",
            "warnings": ["File format folded into COPY INTO / Spark Parquet options."],
            "auto_apply": False,
        }

    # sequence, stage, etc.
    return {
        "object_type": obj_type,
        "source_fqn": source_fqn,
        "target_fqn": tgt_fqn,
        "kind": "NONE",
        "source_sql": None,
        "statements": [],
        "artifacts": {},
        "status": "Unsupported",
        "warnings": [f"Snowflake {obj_type} has no direct automated DDL; manual setup recommended."],
        "auto_apply": False,
    }
