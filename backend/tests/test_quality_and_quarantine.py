"""Tests for Data Quality rules, Quarantine Zone APIs, and Table Size metrics."""

from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app.db.models import CanonicalObject, Migration, QuarantineRecord
from backend.app.db.session import get_session_factory


def test_quality_rules_and_quarantine_apis(test_client: TestClient) -> None:
    factory = get_session_factory()
    with factory() as db:
        mig = Migration(
            id="mig-dq-1",
            name="DQ Test",
            source_type="snowflake",
            destination_type="databricks",
            source_config={"account": "a", "user": "u", "password": "env:SNOWFLAKE_PASSWORD"},
            destination_config={"host": "https://dbx", "token": "env:DATABRICKS_TOKEN", "catalog": "main"},
            scope={"database": "DB", "schemas": ["APP"]},
        )
        db.add(mig)
        db.add(
            CanonicalObject(
                migration_id="mig-dq-1",
                object_type="table",
                source_fqn="DB.APP.CUSTOMERS",
                target_fqn="main.db__app.customers",
                source_schema={"row_count": 100, "size_bytes": 2048},
                target_schema={"columns": []},
            )
        )
        db.commit()

    # 1. Table size metrics in /mappings
    map_resp = test_client.get("/api/v1/migrations/mig-dq-1/mappings")
    assert map_resp.status_code == 200
    assert map_resp.json()[0]["size_bytes"] == 2048
    assert map_resp.json()[0]["size_human"] == "2.0 KB"
    assert map_resp.json()[0]["size_class"] == "SMALL"

    # 2. Create & list DQ rule
    create_resp = test_client.post(
        "/api/v1/migrations/mig-dq-1/quality/rules",
        json={
            "table_fqn": "DB.APP.CUSTOMERS",
            "column_name": "EMAIL",
            "rule_type": "NOT_NULL",
            "action": "QUARANTINE",
        },
    )
    assert create_resp.status_code == 201
    rule_id = create_resp.json()["id"]

    list_resp = test_client.get("/api/v1/migrations/mig-dq-1/quality/rules")
    assert list_resp.status_code == 200
    assert len(list_resp.json()) == 1

    # 3. Quarantine list
    q_resp = test_client.get("/api/v1/migrations/mig-dq-1/quarantine")
    assert q_resp.status_code == 200
    assert q_resp.json() == []

    # 4. Delete DQ rule
    del_resp = test_client.delete(f"/api/v1/migrations/mig-dq-1/quality/rules/{rule_id}")
    assert del_resp.status_code == 204

    # 5. Suggest DQ rules
    sug_resp = test_client.post("/api/v1/migrations/mig-dq-1/quality/rules/suggest")
    assert sug_resp.status_code == 200
    assert "suggested_count" in sug_resp.json()
    assert "rules" in sug_resp.json()

    # 6. Bulk discard & promote quarantine records
    with factory() as db:
        db.add_all(
            [
                QuarantineRecord(
                    id="q-bulk-1",
                    migration_id="mig-dq-1",
                    table_fqn="DB.APP.CUSTOMERS",
                    rows_read=10,
                    good_rows=8,
                    bad_rows=2,
                    quarantine_uri="",
                    status="HELD",
                ),
                QuarantineRecord(
                    id="q-bulk-2",
                    migration_id="mig-dq-1",
                    table_fqn="DB.APP.ORDERS",
                    rows_read=5,
                    good_rows=4,
                    bad_rows=1,
                    quarantine_uri="",
                    status="HELD",
                ),
            ]
        )
        db.commit()

    promote_all_resp = test_client.post(
        "/api/v1/migrations/mig-dq-1/quarantine/bulk-decision",
        json={"status": "PROMOTED"},
    )
    assert promote_all_resp.status_code == 200
    assert promote_all_resp.json()["updated_count"] == 2
    assert promote_all_resp.json()["failed_count"] == 0

    with factory() as db:
        db.add(
            QuarantineRecord(
                id="q-bulk-3",
                migration_id="mig-dq-1",
                table_fqn="DB.APP.CUSTOMERS",
                rows_read=3,
                good_rows=2,
                bad_rows=1,
                quarantine_uri="",
                status="HELD",
            )
        )
        db.commit()

    discard_all_resp = test_client.post(
        "/api/v1/migrations/mig-dq-1/quarantine/bulk-decision",
        json={"status": "DISCARDED"},
    )
    assert discard_all_resp.status_code == 200
    assert discard_all_resp.json()["updated_count"] == 1
    assert discard_all_resp.json()["records"][0]["status"] == "DISCARDED"
