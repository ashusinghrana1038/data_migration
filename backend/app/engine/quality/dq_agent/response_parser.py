"""Parses and validates structured JSON rule output from the Data Quality AI Agent."""

from __future__ import annotations

import json
import re
from typing import Any

_FENCE_RE = re.compile(r"```(?:json)?\s*([\s\S]*?)\s*```", re.IGNORECASE)
_ALLOWED_RULE_TYPES = {"NOT_NULL", "UNIQUE", "REGEX", "RANGE", "ALLOWED_VALUES", "MAX_LENGTH"}
_ALLOWED_DIMENSIONS = {"completeness", "uniqueness", "validity"}


def _extract_json(raw_text: str) -> dict[str, Any]:
    cleaned = raw_text.strip()
    match = _FENCE_RE.search(cleaned)
    if match:
        cleaned = match.group(1).strip()
    try:
        parsed = json.loads(cleaned)
    except json.JSONDecodeError:
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start == -1 or end == -1 or end <= start:
            raise ValueError("DQ Agent response did not contain valid JSON.")
        parsed = json.loads(cleaned[start : end + 1])

    if not isinstance(parsed, dict) or not isinstance(parsed.get("rules"), list):
        raise ValueError("DQ Agent JSON must be an object containing a 'rules' list.")
    return parsed


def _default_dimension(rule_type: str) -> str:
    if rule_type == "NOT_NULL":
        return "completeness"
    if rule_type == "UNIQUE":
        return "uniqueness"
    return "validity"


def parse_agent_dq_response(
    raw_text: str,
    valid_columns: set[str],
) -> list[dict[str, Any]]:
    """Validate and normalize LLM-generated DQ rules for a table."""
    payload = _extract_json(raw_text)
    normalized: list[dict[str, Any]] = []
    valid_lower = {c.lower(): c for c in valid_columns}

    for item in payload["rules"]:
        if not isinstance(item, dict):
            continue
        col_raw = str(item.get("column_name") or "").strip()
        col_key = col_raw.lower()
        if col_key not in valid_lower:
            continue
        rule_type = str(item.get("rule_type") or "").strip().upper()
        if rule_type not in _ALLOWED_RULE_TYPES:
            continue

        dimension = str(item.get("dimension") or "").strip().lower()
        if dimension not in _ALLOWED_DIMENSIONS:
            dimension = _default_dimension(rule_type)

        severity = str(item.get("severity") or "Warning").strip().lower()
        action = "QUARANTINE" if severity in {"error", "quarantine"} else "WARNING"
        params = item.get("params") if isinstance(item.get("params"), dict) else {}
        rationale = str(item.get("rationale") or "").strip()

        normalized.append(
            {
                "column_name": valid_lower[col_key],
                "dimension": dimension,
                "rule_type": rule_type,
                "params": {**params, "rationale": rationale} if rationale else params,
                "action": action,
                "severity": "Error" if action == "QUARANTINE" else "Warning",
                "rationale": rationale,
            }
        )

    return normalized
