"""Builds structured table and column metadata context for the DQ Agent."""

from __future__ import annotations

from typing import Any


def build_table_dq_context(
    *,
    source_fqn: str,
    target_fqn: str,
    columns: list[dict[str, Any]],
    row_count: int = 0,
) -> dict[str, Any]:
    """Assemble metadata-only table context for LLM Data Quality rule generation."""
    col_contexts: list[dict[str, Any]] = []
    for col in columns:
        if not col.get("target_type"):
            continue
        col_contexts.append(
            {
                "name": col.get("target_name") or col.get("name"),
                "source_type": col.get("source_type"),
                "target_type": col.get("target_type"),
                "nullable": bool(col.get("nullable", True)),
                "is_primary_key": bool(col.get("is_primary_key", False)),
            }
        )
    return {
        "source_table": source_fqn,
        "target_table": target_fqn,
        "row_count": row_count,
        "columns": col_contexts,
    }
