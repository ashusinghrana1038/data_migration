"""Parses and validates structured JSON responses from the AutoMapper AI agent."""

from __future__ import annotations

import json
import re
from typing import Any

from backend.app.db.models import CompatibilityStatus

_FENCE_RE = re.compile(r"```(?:json)?\s*([\s\S]*?)\s*```", re.IGNORECASE)


def _extract_json_payload(raw_text: str) -> dict[str, Any]:
    cleaned = raw_text.strip()
    fence_match = _FENCE_RE.search(cleaned)
    if fence_match:
        cleaned = fence_match.group(1).strip()

    try:
        parsed = json.loads(cleaned)
    except json.JSONDecodeError:
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start == -1 or end == -1 or end <= start:
            raise ValueError("AutoMapper LLM response did not contain valid JSON.")
        parsed = json.loads(cleaned[start : end + 1])

    if not isinstance(parsed, dict) or not isinstance(parsed.get("columns"), list):
        raise ValueError("AutoMapper LLM JSON must be an object with a 'columns' list.")
    return parsed


def _normalize_status(raw_status: str | None, target_type: str | None) -> str:
    upper = (raw_status or "").strip().upper()
    if upper == "UNSUPPORTED" or upper == "NO_MAPPING" or not target_type:
        return CompatibilityStatus.UNSUPPORTED.value
    if upper == "EXACT":
        return CompatibilityStatus.EXACT.value
    return CompatibilityStatus.CONVERTED.value


def parse_agent_table_response(
    raw_text: str,
    source_columns: list[dict[str, Any]],
    supported_types: list[str] | None = None,
    destination_system: str | None = None,
) -> tuple[list[dict[str, Any]], str | None]:
    """Validate agent output against source columns and return (mapped_columns, table_reasoning)."""
    payload = _extract_json_payload(raw_text)
    table_reasoning = payload.get("table_reasoning")
    allowed_base = {t.strip().upper() for t in supported_types} if supported_types else None

    by_source: dict[str, dict[str, Any]] = {}
    for item in payload["columns"]:
        if isinstance(item, dict) and item.get("source_column"):
            by_source[str(item["source_column"]).strip().lower()] = item

    mapped_columns: list[dict[str, Any]] = []
    for src_col in source_columns:
        src_name = str(src_col["name"])
        agent_item = by_source.get(src_name.strip().lower())
        if agent_item is None:
            raise ValueError(f"AutoMapper LLM omitted column '{src_name}' in response.")

        raw_target_type = agent_item.get("target_type")
        target_type = str(raw_target_type).strip() if raw_target_type else None
        status = _normalize_status(agent_item.get("compatibility_status"), target_type)

        # Guardrail: reject any target base type not supported by destination capabilities
        if target_type and allowed_base:
            base_type = target_type.split("(", 1)[0].split("<", 1)[0].strip().upper()
            if base_type not in allowed_base:
                status = CompatibilityStatus.UNSUPPORTED.value
                target_type = None
                agent_item["unmapped_reason"] = (
                    f"Target type '{base_type}' is not natively supported by destination."
                )

        if status == CompatibilityStatus.UNSUPPORTED.value:
            target_type = None
            confidence = 0.0
            reasoning = (
                agent_item.get("unmapped_reason")
                or agent_item.get("reasoning")
                or f"Source type '{src_col.get('data_type')}' is unsupported in target."
            )
            unmapped_reason = reasoning
        else:
            raw_conf = float(agent_item.get("confidence", 0.85))
            confidence = round(max(0.0, min(1.0, raw_conf)), 2)
            reasoning = str(agent_item.get("reasoning") or "Mapped by AutoMapper agent.")
            unmapped_reason = None

        raw_target_name = str(agent_item.get("target_column") or src_name).strip()
        target_name = (
            raw_target_name.lower()
            if (destination_system or "").lower() == "databricks"
            else raw_target_name
        )
        canonical_type = str(
            agent_item.get("canonical_type")
            or (src_col.get("data_type") or "").split("(")[0].strip().upper()
        )

        mapped_columns.append(
            {
                "name": src_name,
                "target_name": target_name,
                "source_type": src_col.get("data_type"),
                "canonical_type": canonical_type,
                "target_type": target_type,
                "nullable": src_col.get("nullable", True),
                "compatibility_status": status,
                "confidence": confidence,
                "confidence_reason": reasoning,
                "unmapped_reason": unmapped_reason,
                "agent_mapped": True,
            }
        )

    return mapped_columns, str(table_reasoning) if table_reasoning else None
