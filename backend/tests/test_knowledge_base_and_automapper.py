"""Tests for Knowledge Base templates and AutoMapper PII/confidence."""

from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app.engine.mapping.automapper import AutoMapper, detect_pii


def test_automapper_detects_pii_and_confidence() -> None:
    is_email_pii, email_mask = detect_pii("customer_email")
    assert is_email_pii is True
    assert email_mask == "hash"

    is_card_pii, card_mask = detect_pii("credit_card_number")
    assert is_card_pii is True
    assert card_mask == "redact"

    is_id_pii, id_mask = detect_pii("order_id")
    assert is_id_pii is False
    assert id_mask is None

    enriched, avg_conf, masking = AutoMapper().enrich_columns(
        [
            {"name": "order_id", "compatibility_status": "Exact"},
            {"name": "customer_email", "compatibility_status": "Converted"},
        ]
    )
    assert avg_conf == 0.92 or avg_conf == 0.93
    assert masking == {"customer_email": "hash"}
    assert enriched[0]["confidence"] == 1.0
    assert enriched[1]["pii_detected"] is True


def test_knowledge_base_default_and_custom_template_api(test_client: TestClient) -> None:
    list_resp = test_client.get(
        "/api/v1/templates",
        params={"source_type": "snowflake", "destination_type": "databricks"},
    )
    assert list_resp.status_code == 200
    templates = list_resp.json()
    assert len(templates) == 1
    default_id = templates[0]["id"]
    assert templates[0]["is_default"] is True

    create_resp = test_client.post(
        "/api/v1/templates",
        json={
            "pathway_id": "snowflake_to_databricks",
            "name": "Strict String Variant",
            "base_template_id": default_id,
            "rules": {
                "VARIANT": {"canonical": "JSON", "target": "STRING", "status": "Converted"}
            },
        },
    )
    assert create_resp.status_code == 201
    custom = create_resp.json()
    assert custom["is_default"] is False
    assert custom["rules"]["VARIANT"]["target"] == "STRING"
