"""AutoMapper AI Agent: LLM-driven schema mapping with reasoning."""

from __future__ import annotations

from typing import Any

from backend.app.db.models import CompatibilityStatus
from backend.app.engine.mapping.automapper.context_builder import build_table_mapping_context
from backend.app.engine.mapping.automapper.llm_client import invoke_anthropic_foundry
from backend.app.engine.mapping.automapper.prompts import SYSTEM_PROMPT, build_user_prompt
from backend.app.engine.mapping.automapper.response_parser import parse_agent_table_response


class AutoMapper:
    """AI Agent that maps source table columns to target columns/types with reasoning."""

    def map_table(
        self,
        *,
        source_system: str,
        destination_system: str,
        source_fqn: str,
        target_fqn: str,
        source_columns: list[dict[str, Any]],
    ) -> tuple[list[dict[str, Any]], float, str, list[str], str | None]:
        """Run the AutoMapper AI agent for a single table.

        Returns:
            (mapped_columns, avg_confidence, overall_status, warnings, table_reasoning)
        """
        if not source_columns:
            return [], 1.0, CompatibilityStatus.EXACT.value, [], None

        context = build_table_mapping_context(
            source_system=source_system,
            destination_system=destination_system,
            source_fqn=source_fqn,
            target_fqn=target_fqn,
            columns=source_columns,
        )
        user_prompt = build_user_prompt(context)
        raw_response = invoke_anthropic_foundry(SYSTEM_PROMPT, user_prompt)
        mapped_columns, table_reasoning = parse_agent_table_response(raw_response, source_columns)

        confidences: list[float] = []
        warnings: list[str] = []
        overall_status = CompatibilityStatus.EXACT.value

        for col in mapped_columns:
            confidences.append(col["confidence"])

            if col["compatibility_status"] == CompatibilityStatus.UNSUPPORTED.value:
                overall_status = CompatibilityStatus.UNSUPPORTED.value
                if col.get("unmapped_reason"):
                    warnings.append(col["unmapped_reason"])
            elif (
                col["compatibility_status"] == CompatibilityStatus.CONVERTED.value
                and overall_status != CompatibilityStatus.UNSUPPORTED.value
            ):
                overall_status = CompatibilityStatus.CONVERTED.value

        avg_conf = round(sum(confidences) / len(confidences), 2) if confidences else 1.0
        return mapped_columns, avg_conf, overall_status, warnings, table_reasoning
