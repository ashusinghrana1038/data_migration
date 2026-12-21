"""Data Quality AI Agent: LLM-driven DQ rule generation."""

from __future__ import annotations

from typing import Any

from backend.app.engine.mapping.automapper.llm_client import invoke_anthropic_foundry
from backend.app.engine.quality.dq_agent.context_builder import build_table_dq_context
from backend.app.engine.quality.dq_agent.prompts import SYSTEM_PROMPT, build_user_prompt
from backend.app.engine.quality.dq_agent.response_parser import parse_agent_dq_response


class DQAgent:
    """Generates Data Quality rules per table using Anthropic Foundry (claude-haiku-4-5)."""

    def generate_rules_for_table(
        self,
        *,
        source_fqn: str,
        target_fqn: str,
        columns: list[dict[str, Any]],
        row_count: int = 0,
    ) -> list[dict[str, Any]]:
        context = build_table_dq_context(
            source_fqn=source_fqn,
            target_fqn=target_fqn,
            columns=columns,
            row_count=row_count,
        )
        if not context["columns"]:
            return []

        valid_columns = {str(c["name"]) for c in context["columns"] if c.get("name")}
        user_prompt = build_user_prompt(context)
        raw_response = invoke_anthropic_foundry(SYSTEM_PROMPT, user_prompt)
        return parse_agent_dq_response(raw_response, valid_columns)
