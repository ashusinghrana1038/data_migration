"""Tests for deterministic Step 10 ValidationEngine."""

from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app.connectors.registry import ConnectorRegistry
from backend.app.db.models import CanonicalObject, Migration, ValidationStatus
from backend.app.db.session import get_session_factory
from backend.app.engine.validation.validator import ValidationEngine
from tests.conftest import FakeDestinationConnector, FakeSourceConnector


def test_validation_detects_row_count_mismatch(
    test_client: TestClient, memory_bundle, monkeypatch
) -> None:
    resp = test_client.post(
        "/api/v1/migrations",
        json={
            "name": "Mismatch Check",
            "source_type": "snowflake",
            "destination_type": "databricks",
            "source_config": {"account": "a", "user": "u", "password": "env:SNOWFLAKE_PASSWORD"},
            "destination_config": {"host": "h", "token": "env:DATABRICKS_TOKEN", "catalog": "main"},
            "scope": {"database": "SALES_DB"},
            "auto_prepare": False,
        },
    )
    mig_id = resp.json()["id"]

    reg = ConnectorRegistry()
    reg.register_source("snowflake", lambda: FakeSourceConnector())  # type: ignore[arg-type]
    reg.register_destination("databricks", lambda: FakeDestinationConnector(target_row_count=599_000))  # type: ignore[arg-type]
    monkeypatch.setattr("backend.app.engine.validation.validator.get_cloud_adapters", lambda _: memory_bundle)

    factory = get_session_factory()
    with factory() as db:
        db.add(
            CanonicalObject(
                migration_id=mig_id,
                object_type="table",
                source_fqn="SALES_DB.PUBLIC.ORDERS",
                target_fqn="main.public.orders",
                source_schema={"columns": [{"name": "ID"}]},
                target_schema={"columns": [{"name": "id"}]},
            )
        )
        db.commit()

        mig = db.get(Migration, mig_id)
        assert mig is not None
        results = ValidationEngine(connector_registry=reg).validate_migration(mig, db)
        row_check = next(r for r in results if r.check_type == "row_count")
        assert row_check.status == ValidationStatus.FAIL.value
        assert row_check.source_value == "600000"
        assert row_check.target_value == "599000"


def test_deep_validation_null_and_aggregate_checks(
    test_client: TestClient, memory_bundle, monkeypatch
) -> None:
    resp = test_client.post(
        "/api/v1/migrations",
        json={
            "name": "Deep Validation Check",
            "source_type": "snowflake",
            "destination_type": "databricks",
            "source_config": {"account": "a", "user": "u", "password": "env:SNOWFLAKE_PASSWORD"},
            "destination_config": {"host": "h", "token": "env:DATABRICKS_TOKEN", "catalog": "main"},
            "scope": {"database": "SALES_DB"},
            "auto_prepare": False,
        },
    )
    mig_id = resp.json()["id"]

    class DeepSource(FakeSourceConnector):
        def compute_validation_metrics(self, table_fqn: str, checks: list[str], columns=None):
            return {
                "table_fqn": table_fqn,
                "row_count": 100,
                "null_counts": {"id": 0},
                "aggregates": {"amount": {"sum": "500.0", "min": "1.0", "max": "50.0"}},
            }

    class DeepDest(FakeDestinationConnector):
        def compute_validation_metrics(self, table_fqn: str, checks: list[str], columns=None):
            return {
                "table_fqn": table_fqn,
                "row_count": 100,
                "columns": ["id", "amount"],
                "null_counts": {"id": 0},
                "aggregates": {"amount": {"sum": "500.0", "min": "1.0", "max": "50.0"}},
            }

    reg = ConnectorRegistry()
    reg.register_source("snowflake", lambda: DeepSource())  # type: ignore[arg-type]
    reg.register_destination("databricks", lambda: DeepDest())  # type: ignore[arg-type]
    monkeypatch.setattr("backend.app.engine.validation.validator.get_cloud_adapters", lambda _: memory_bundle)

    factory = get_session_factory()
    with factory() as db:
        db.add(
            CanonicalObject(
                migration_id=mig_id,
                object_type="table",
                source_fqn="SALES_DB.PUBLIC.ORDERS",
                target_fqn="main.public.orders",
                source_schema={"columns": [{"name": "ID"}, {"name": "AMOUNT"}]},
                target_schema={"columns": [{"name": "id"}, {"name": "amount"}]},
            )
        )
        db.commit()
        mig = db.get(Migration, mig_id)
        assert mig is not None
        results = ValidationEngine(connector_registry=reg).validate_migration(mig, db)
        by_type = {r.check_type: r.status for r in results}
        assert by_type["row_count"] == "PASS"
        assert by_type["schema"] == "PASS"
        assert by_type["null_count"] == "PASS"
        assert by_type["aggregate"] == "PASS"
