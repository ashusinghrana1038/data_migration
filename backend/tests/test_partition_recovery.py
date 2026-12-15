"""End-to-end 11-step flow & mid-run partition crash/recovery tests."""

from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app.connectors.registry import ConnectorRegistry
from backend.app.db.models import Migration, MigrationStatus, PartitionManifest, PartitionStatus
from backend.app.db.session import get_session_factory
from backend.app.engine.execution.orchestrator import MigrationOrchestrator
from backend.app.engine.validation.validator import ValidationEngine
from tests.conftest import FakeDestinationConnector, FakeSourceConnector


def test_e2e_api_and_partition_recovery(
    test_client: TestClient, memory_bundle, monkeypatch
) -> None:
    # 1. Step 1: Create migration via REST API
    create_resp = test_client.post(
        "/api/v1/migrations",
        json={
            "name": "Sales Migration",
            "source_type": "snowflake",
            "destination_type": "databricks",
            "source_config": {"account": "acct", "user": "usr", "password": "env:SNOWFLAKE_PASSWORD"},
            "destination_config": {"host": "https://dbx.example", "token": "env:DATABRICKS_TOKEN", "catalog": "main"},
            "scope": {"database": "SALES_DB", "schemas": ["PUBLIC"]},
            "cloud_target": "azure",
            "auto_prepare": False,
        },
    )
    assert create_resp.status_code == 201
    mig_id = create_resp.json()["id"]
    assert create_resp.json()["status"] == "CREATED"

    # Wire test connectors into a local registry for Steps 2-11
    fake_src = FakeSourceConnector(fail_partition=0)
    fake_dst = FakeDestinationConnector(target_row_count=600_000)

    test_registry = ConnectorRegistry()
    test_registry.register_source("snowflake", lambda: fake_src)  # type: ignore[arg-type]
    test_registry.register_destination("databricks", lambda: fake_dst)  # type: ignore[arg-type]

    monkeypatch.setattr("backend.app.engine.discovery.discovery_service.get_connector_registry", lambda: test_registry)
    monkeypatch.setattr("backend.app.engine.discovery.discovery_service.get_cloud_adapters", lambda _: memory_bundle)

    # 2. Step 2: Trigger discovery via API
    disc_resp = test_client.post(f"/api/v1/migrations/{mig_id}/discovery")
    assert disc_resp.status_code == 200
    assert disc_resp.json()["details"]["tables_discovered"] == 1

    # 2b. Step 3: Run AutoMapper / compatibility mappings via API
    map_resp = test_client.post(f"/api/v1/migrations/{mig_id}/mappings")
    assert map_resp.status_code == 200

    # 3. Step 4: Generate & approve plan via API
    plan_resp = test_client.post(f"/api/v1/migrations/{mig_id}/plan")
    assert plan_resp.status_code == 200
    approve_resp = test_client.post(
        f"/api/v1/migrations/{mig_id}/plan/approve",
        json={"approved_by": "lead_engineer", "auto_execute": False},
    )
    assert approve_resp.status_code == 200
    assert approve_resp.json()["status"] == "APPROVED"

    # 4. Steps 5-8: Run orchestrator — partition 0 fails on first attempt
    class TestDispatcher:
        def get_adapters(self, _):
            return memory_bundle

        def staging_prefix(self, m):
            return f"migration-data/{m.id}"

        def write_table_manifest(self, adapters, migration_id, table_fqn, partition_records):
            return adapters.storage.write_json(
                f"migration-data/{migration_id}/{table_fqn.replace('.', '/')}/manifest.json",
                {"partitions": partition_records},
            )

    orchestrator = MigrationOrchestrator(
        connector_registry=test_registry,
        dispatcher=TestDispatcher(),  # type: ignore[arg-type]
        validator=ValidationEngine(connector_registry=test_registry),
    )
    monkeypatch.setattr("backend.app.engine.validation.validator.get_cloud_adapters", lambda _: memory_bundle)

    factory = get_session_factory()
    with factory() as db:
        mig = db.get(Migration, mig_id)
        assert mig is not None
        try:
            orchestrator.execute(mig, db)
            assert False, "Expected simulated failure on partition 0"
        except RuntimeError:
            pass

        db.refresh(mig)
        assert mig.status == MigrationStatus.FAILED.value
        pm = db.query(PartitionManifest).filter(PartitionManifest.migration_id == mig_id).first()
        assert pm is not None
        assert pm.status == PartitionStatus.FAILED.value
        assert pm.retry_count == 1

        # 5. Retry failed partitions — succeeds cleanly with zero duplicate loads
        orchestrator.execute(mig, db, retry_only=True)
        db.refresh(mig)
        assert mig.status == MigrationStatus.COMPLETED.value
        assert len(fake_dst.loaded_files) == 1

    # 6. Step 11: Verify final report via API
    report_resp = test_client.get(f"/api/v1/migrations/{mig_id}/report")
    assert report_resp.status_code == 200
    report = report_resp.json()
    assert report["status"] == "COMPLETED"
    assert report["summary"]["validation_passed"] == 2
    assert report["summary"]["validation_failed"] == 0
