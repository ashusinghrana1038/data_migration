"""Tests for WaveService (Pilot + dependency-ordered waves)."""

from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app.db.models import CanonicalObject, Migration, MigrationPlan
from backend.app.db.session import get_session_factory
from backend.app.engine.planning.wave_service import WaveService


def test_wave_service_creates_pilot_and_subsequent_waves(test_client: TestClient) -> None:
    resp = test_client.post(
        "/api/v1/migrations",
        json={
            "name": "Wave Test",
            "source_type": "snowflake",
            "destination_type": "databricks",
            "source_config": {"account": "a", "user": "u", "password": "env:SNOWFLAKE_PASSWORD"},
            "destination_config": {"host": "h", "token": "env:DATABRICKS_TOKEN", "catalog": "main"},
            "scope": {"database": "SALES_DB"},
            "auto_prepare": False,
        },
    )
    mig_id = resp.json()["id"]

    factory = get_session_factory()
    with factory() as db:
        db.add_all(
            [
                CanonicalObject(
                    migration_id=mig_id,
                    object_type="table",
                    source_fqn="SALES_DB.APP.TINY",
                    target_fqn="main.sales_db__app.tiny",
                    source_schema={"row_count": 10},
                ),
                CanonicalObject(
                    migration_id=mig_id,
                    object_type="table",
                    source_fqn="SALES_DB.APP.BIG_A",
                    target_fqn="main.sales_db__app.big_a",
                    source_schema={"row_count": 50000},
                ),
                CanonicalObject(
                    migration_id=mig_id,
                    object_type="table",
                    source_fqn="SALES_DB.APP.BIG_B",
                    target_fqn="main.sales_db__app.big_b",
                    source_schema={"row_count": 80000},
                ),
            ]
        )
        db.add(MigrationPlan(migration_id=mig_id, version=1, execution_steps=[], partition_strategies={}))
        db.commit()

        mig = db.get(Migration, mig_id)
        assert mig is not None
        waves = WaveService().generate_waves(mig, db, max_tables_per_wave=1)
        assert len(waves) == 3
        assert waves[0].wave_number == 1
        assert waves[0].tables == ["SALES_DB.APP.TINY"]

        approved = WaveService().approve_wave(mig_id, 1, "lead", db)
        assert approved.status == "APPROVED"
