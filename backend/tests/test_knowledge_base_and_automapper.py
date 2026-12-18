"""Tests for AutoMapper AI agent table mapping."""

from __future__ import annotations

import json
from unittest.mock import patch

from backend.app.engine.mapping.automapper import AutoMapper


def test_automapper_maps_table_with_reasoning() -> None:
    mock_llm_json = json.dumps(
        {
            "table_reasoning": "Mapped orders table.",
            "columns": [
                {
                    "source_column": "order_id",
                    "target_column": "order_id",
                    "target_type": "DECIMAL(38,0)",
                    "canonical_type": "DECIMAL",
                    "compatibility_status": "Exact",
                    "confidence": 1.0,
                    "reasoning": "Exact key match.",
                    "unmapped_reason": None,
                },
                {
                    "source_column": "customer_email",
                    "target_column": "customer_email",
                    "target_type": "STRING",
                    "canonical_type": "STRING",
                    "compatibility_status": "Converted",
                    "confidence": 0.95,
                    "reasoning": "TEXT maps to STRING.",
                    "unmapped_reason": None,
                },
            ],
        }
    )

    with patch(
        "backend.app.engine.mapping.automapper.automapper.invoke_anthropic_foundry",
        return_value=mock_llm_json,
    ):
        cols, avg_conf, status, warnings, tbl_reason = AutoMapper().map_table(
            source_system="snowflake",
            destination_system="databricks",
            source_fqn="DB.APP.ORDERS",
            target_fqn="cat.db__app.orders",
            source_columns=[
                {"name": "order_id", "data_type": "NUMBER(38,0)", "nullable": False},
                {"name": "customer_email", "data_type": "TEXT", "nullable": True},
            ],
        )

    assert avg_conf == 0.98 or avg_conf == 0.97
    assert status == "Converted"
    assert warnings == []
    assert tbl_reason == "Mapped orders table."
    assert cols[0]["confidence"] == 1.0
    assert cols[1]["target_type"] == "STRING"
