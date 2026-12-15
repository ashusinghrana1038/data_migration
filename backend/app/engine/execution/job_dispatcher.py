"""Job Dispatcher: routes data movement & Spark jobs to the selected Cloud Execution Plane."""

from __future__ import annotations

from typing import Any

from backend.app.adapters.base import CloudAdapterBundle, get_cloud_adapters
from backend.app.config import BACKEND_ROOT
from backend.app.db.models import Migration


class JobDispatcher:
    """Selects and dispatches execution tasks to AWS or Azure based on migration.cloud_target."""

    def get_adapters(self, migration: Migration) -> CloudAdapterBundle:
        return get_cloud_adapters(migration.cloud_target)

    def staging_prefix(self, migration: Migration) -> str:
        return f"migration-data/{migration.id}"

    def write_table_manifest(
        self,
        adapters: CloudAdapterBundle,
        migration_id: str,
        table_fqn: str,
        partition_records: list[dict[str, Any]],
    ) -> str:
        safe_table = table_fqn.replace(".", "/")
        manifest_uri = f"migration-data/{migration_id}/{safe_table}/manifest.json"
        payload = {
            "migration_id": migration_id,
            "table_fqn": table_fqn,
            "partitions": partition_records,
            "total_rows": sum(int(p.get("row_count", 0)) for p in partition_records),
        }
        return adapters.storage.write_json(manifest_uri, payload)

    def dispatch_spark_transform(
        self,
        adapters: CloudAdapterBundle,
        migration_id: str,
        table_fqn: str,
        args: dict[str, Any],
    ) -> dict[str, Any]:
        job_name = f"{migration_id[:8]}-{table_fqn.replace('.', '_')}"
        run_id = adapters.compute.submit_spark_job(
            job_name=job_name,
            script_path=str(BACKEND_ROOT / "processing" / "spark_jobs" / "transform_and_stage.py"),
            args={"migration_id": migration_id, **args},
        )
        if hasattr(adapters.compute, "wait_for_job"):
            return adapters.compute.wait_for_job(run_id)
        return adapters.compute.get_job_status(run_id)
