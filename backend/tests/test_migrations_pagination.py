"""Tests for server-side pagination and ordering of GET /api/v1/migrations."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from backend.app.db.models import Migration
from backend.app.db.session import get_session_factory


def test_migrations_pagination_and_newest_first_order(test_client: TestClient) -> None:
    now = datetime.now(timezone.utc)
    factory = get_session_factory()
    with factory() as db:
        db.add_all(
            [
                Migration(
                    id="mig-page-1",
                    name="Oldest Created Oldest Updated",
                    source_type="snowflake",
                    destination_type="databricks",
                    status="CREATED",
                    created_at=now - timedelta(hours=5),
                    updated_at=now - timedelta(hours=5),
                ),
                Migration(
                    id="mig-page-2",
                    name="Older Created Newly Updated",
                    source_type="snowflake",
                    destination_type="databricks",
                    status="COMPLETED",
                    created_at=now - timedelta(hours=4),
                    updated_at=now - timedelta(minutes=2),
                ),
                Migration(
                    id="mig-page-3",
                    name="Second Newest",
                    source_type="snowflake",
                    destination_type="snowflake",
                    status="FAILED",
                    created_at=now - timedelta(hours=1),
                    updated_at=now - timedelta(hours=1),
                ),
            ]
        )
        db.commit()

    # Unpaginated preserves backwards-compatible list ordered by updated_at/created_at DESC
    list_resp = test_client.get("/api/v1/migrations")
    assert list_resp.status_code == 200
    assert [m["id"] for m in list_resp.json()] == ["mig-page-2", "mig-page-3", "mig-page-1"]

    # Page 1 of size 2 returns newest 2 first + metadata
    page1 = test_client.get("/api/v1/migrations", params={"page": 1, "page_size": 2})
    assert page1.status_code == 200
    p1_data = page1.json()
    assert p1_data["total"] == 3
    assert p1_data["page"] == 1
    assert p1_data["total_pages"] == 2
    assert [m["id"] for m in p1_data["items"]] == ["mig-page-2", "mig-page-3"]
    assert p1_data["counts"]["All"] == 3
    assert p1_data["counts"]["Completed"] == 1
    assert p1_data["counts"]["Failed"] == 1
    assert "snowflake->databricks" in p1_data["pathways"]
    assert "snowflake->snowflake" in p1_data["pathways"]

    # Page 2 returns oldest item
    page2 = test_client.get("/api/v1/migrations", params={"page": 2, "page_size": 2})
    assert page2.status_code == 200
    assert [m["id"] for m in page2.json()["items"]] == ["mig-page-1"]

    # Filter by status and pathway
    filtered = test_client.get(
        "/api/v1/migrations",
        params={"page": 1, "page_size": 10, "status": "Failed", "pathway": "snowflake->snowflake"},
    )
    assert filtered.status_code == 200
    assert filtered.json()["total"] == 1
    assert filtered.json()["items"][0]["id"] == "mig-page-3"
