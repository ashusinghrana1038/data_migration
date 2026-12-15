"""Pytest fixtures and in-memory test doubles (strictly isolated to tests/)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from backend.app.adapters.base import (
    CloudAdapterBundle,
    ComputeAdapter,
    SecretsAdapter,
    StorageAdapter,
    TelemetryAdapter,
)
from backend.app.connectors.base import (
    ConnectorCapabilities,
    DestinationConnector,
    DiscoveryResult,
    ExtractResult,
    LoadResult,
    PartitionSpec,
    SourceConnector,
    TableMetadata,
)
from backend.app.db.session import init_db
from backend.app.main import create_app


class InMemoryStorageAdapter(StorageAdapter):
    def __init__(self) -> None:
        self.files: dict[str, bytes] = {}

    def write_bytes(self, uri: str, data: bytes) -> str:
        self.files[uri] = data
        return uri

    def read_bytes(self, uri: str) -> bytes:
        return self.files[uri]

    def write_json(self, uri: str, payload: dict[str, Any]) -> str:
        return self.write_bytes(uri, json.dumps(payload).encode("utf-8"))

    def read_json(self, uri: str) -> dict[str, Any]:
        return json.loads(self.read_bytes(uri).decode("utf-8"))

    def list_objects(self, prefix_uri: str) -> list[str]:
        return [u for u in self.files if u.startswith(prefix_uri)]

    def delete_prefix(self, prefix_uri: str) -> int:
        keys = self.list_objects(prefix_uri)
        for k in keys:
            del self.files[k]
        return len(keys)


class InMemorySecretsAdapter(SecretsAdapter):
    def get_secret(self, reference: str) -> str:
        return "test-secret-value"


class DummyComputeAdapter(ComputeAdapter):
    def submit_worker_job(self, job_name: str, entrypoint: str, args: dict[str, Any]) -> str:
        return f"job-{job_name}"

    def submit_spark_job(self, job_name: str, script_path: str, args: dict[str, Any]) -> str:
        return f"spark-{job_name}"

    def get_job_status(self, run_id: str) -> dict[str, Any]:
        return {"run_id": run_id, "state": "SUCCESS"}


class DummyTelemetryAdapter(TelemetryAdapter):
    def emit_metric(self, name: str, value: float, tags: dict[str, str] | None = None) -> None:
        pass

    def emit_event(self, event_name: str, payload: dict[str, Any]) -> None:
        pass


class FakeSourceConnector(SourceConnector):
    system_name = "snowflake"

    def __init__(self, fail_partition: int | None = None) -> None:
        self.fail_partition = fail_partition
        self.failed_once = False

    def connect(self, config: dict[str, Any], secrets: SecretsAdapter | None = None) -> None:
        pass

    def get_capabilities(self) -> ConnectorCapabilities:
        return ConnectorCapabilities(system_name="snowflake", dialect="snowflake", bulk_mechanism="COPY INTO")

    def discover(self, scope: dict[str, Any]) -> DiscoveryResult:
        return DiscoveryResult(databases=["SALES_DB"], schemas=["PUBLIC"])

    def extract_metadata(self, scope: dict[str, Any]) -> dict[str, Any]:
        return {
            "databases": ["SALES_DB"],
            "schemas": ["PUBLIC"],
            "tables": [
                {
                    "fqn": "SALES_DB.PUBLIC.ORDERS",
                    "row_count": 600_000,
                    "size_bytes": 10_000_000,
                    "columns": [
                        {"name": "ORDER_ID", "data_type": "NUMBER(38,0)", "nullable": False},
                        {"name": "AMOUNT", "data_type": "DECIMAL(12,2)", "nullable": True},
                        {"name": "CREATED_AT", "data_type": "TIMESTAMP_NTZ", "nullable": False},
                    ],
                }
            ],
            "views": [
                {
                    "fqn": "SALES_DB.PUBLIC.HIGH_VALUE_ORDERS",
                    "definition_sql": "SELECT ORDER_ID, AMOUNT FROM SALES_DB.PUBLIC.ORDERS WHERE AMOUNT > 100",
                }
            ],
        }

    def extract_data(
        self,
        table: TableMetadata,
        partition: PartitionSpec,
        staging_prefix: str,
        storage: StorageAdapter,
    ) -> ExtractResult:
        if self.fail_partition is not None and partition.partition_index == self.fail_partition and not self.failed_once:
            self.failed_once = True
            raise RuntimeError("Simulated transient network error on partition extraction")
        uri = f"{staging_prefix}/{table.fqn.replace('.', '/')}/partition-{partition.partition_index:04d}.parquet"
        storage.write_bytes(uri, b"PARQUET_BYTES")
        return ExtractResult(
            table_fqn=table.fqn,
            partition_index=partition.partition_index,
            staging_uri=uri,
            row_count=300_000,
            checksum="abc123",
        )

    def get_changes(self, table_fqn: str, watermark: str | None) -> list[dict[str, Any]]:
        return []

    def compute_validation_metrics(self, table_fqn: str, checks: list[str]) -> dict[str, Any]:
        return {"table_fqn": table_fqn, "row_count": 600_000}


class FakeDestinationConnector(DestinationConnector):
    system_name = "databricks"

    def __init__(self, target_row_count: int = 600_000) -> None:
        self.created_objects: list[str] = []
        self.loaded_files: list[str] = []
        self.applied_metadata: list[str] = []
        self.target_row_count = target_row_count

    def connect(self, config: dict[str, Any], secrets: SecretsAdapter | None = None) -> None:
        pass

    def get_capabilities(self) -> ConnectorCapabilities:
        return ConnectorCapabilities(system_name="databricks", dialect="databricks", bulk_mechanism="COPY INTO / Delta")

    def create_target_objects(self, objects: list[dict[str, Any]]) -> list[str]:
        for obj in objects:
            self.created_objects.append(obj["target_fqn"])
        return self.created_objects

    def load_data(
        self, target_fqn: str, staging_uris: list[str], storage: StorageAdapter
    ) -> LoadResult:
        self.loaded_files.extend(staging_uris)
        return LoadResult(table_fqn=target_fqn, loaded_rows=self.target_row_count, loaded_files=staging_uris)

    def apply_metadata(self, deferred_objects: list[dict[str, Any]]) -> list[dict[str, Any]]:
        for obj in deferred_objects:
            self.applied_metadata.append(obj["target_fqn"])
        return [{"target_fqn": o["target_fqn"], "status": "APPLIED"} for o in deferred_objects]

    def compute_validation_metrics(self, table_fqn: str, checks: list[str]) -> dict[str, Any]:
        return {"table_fqn": table_fqn, "row_count": self.target_row_count}


@pytest.fixture()
def test_client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    db_file = tmp_path / "test_dep.db"
    init_db(f"sqlite:///{db_file}")
    monkeypatch.setenv("SNOWFLAKE_PASSWORD", "dummy")
    monkeypatch.setenv("DATABRICKS_TOKEN", "dummy")
    app = create_app()
    return TestClient(app)


@pytest.fixture()
def memory_bundle() -> CloudAdapterBundle:
    return CloudAdapterBundle(
        cloud="azure",
        storage=InMemoryStorageAdapter(),
        compute=DummyComputeAdapter(),
        secrets=InMemorySecretsAdapter(),
        telemetry=DummyTelemetryAdapter(),
    )
