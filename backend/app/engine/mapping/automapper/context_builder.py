"""Builds structured source and target context for the AutoMapper agent."""

from __future__ import annotations

from typing import Any


def build_table_mapping_context(
    *,
    source_system: str,
    destination_system: str,
    source_fqn: str,
    target_fqn: str,
    columns: list[dict[str, Any]],
    related_column_mappings: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Assemble table-level source metadata and target metadata."""
    col_contexts: list[dict[str, Any]] = [
        {
            "name": col.get("name"),
            "source_type": str(col.get("data_type") or ""),
            "precision": col.get("precision"),
            "scale": col.get("scale"),
            "nullable": col.get("nullable", True),
            "is_primary_key": bool(col.get("is_primary_key", False)),
        }
        for col in columns
    ]

    context = {
        "source_system": source_system,
        "destination_system": destination_system,
        "source_table": source_fqn,
        "target_table": target_fqn,
        "columns": col_contexts,
    }
    if related_column_mappings:
        context["foreign_key_type_constraints"] = related_column_mappings
    return context
