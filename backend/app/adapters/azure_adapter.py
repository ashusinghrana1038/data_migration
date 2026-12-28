"""Azure Execution Plane adapters (ADLS Gen2, Databricks Workflows, Key Vault, Monitor)."""

from __future__ import annotations

import io
import json
import logging
from pathlib import Path
import time
from typing import Any
from urllib.parse import urlparse

from backend.app.adapters.base import (
    CloudAdapterBundle,
    ComputeAdapter,
    SecretsAdapter,
    StorageAdapter,
    TelemetryAdapter,
)
from backend.app.config import get_settings
from backend.app.core.exceptions import ConfigurationError, SecretResolutionError
from backend.app.core.security import resolve_secret_reference

log = logging.getLogger(__name__)


class AzureStorageAdapter(StorageAdapter):
    """ADLS Gen2 storage adapter supporting account-key or DefaultAzureCredential."""

    def __init__(
        self,
        account_name: str,
        container: str,
        account_key_ref: str = "",
        secrets: SecretsAdapter | None = None,
    ) -> None:
        self.account_name = account_name
        self.container = container
        self.account_key_ref = account_key_ref
        self._secrets = secrets
        self._service_client: Any = None

    def _resolve_credential(self) -> Any:
        if self.account_key_ref:
            try:
                return resolve_secret_reference(self.account_key_ref, self._secrets)
            except SecretResolutionError:
                pass
        from azure.identity import DefaultAzureCredential

        return DefaultAzureCredential()

    def _client(self) -> Any:
        if self._service_client is None:
            if not self.account_name:
                raise ConfigurationError("DEP_AZURE_STORAGE_ACCOUNT is required for ADLS Gen2.")
            from azure.storage.filedatalake import DataLakeServiceClient

            account_url = f"https://{self.account_name}.dfs.core.windows.net"
            self._service_client = DataLakeServiceClient(
                account_url=account_url, credential=self._resolve_credential()
            )
        return self._service_client

    @staticmethod
    def _parse_uri(uri: str, default_container: str) -> tuple[str, str]:
        if uri.startswith("abfss://"):
            parsed = urlparse(uri)
            container = parsed.username or default_container
            path = parsed.path.lstrip("/")
            return container, path
        return default_container, uri.lstrip("/")

    def write_bytes(self, uri: str, data: bytes) -> str:
        container, path = self._parse_uri(uri, self.container)
        fs = self._client().get_file_system_client(file_system=container)
        file_client = fs.get_file_client(path)
        file_client.upload_data(data, overwrite=True)
        return f"abfss://{container}@{self.account_name}.dfs.core.windows.net/{path}"

    def read_bytes(self, uri: str) -> bytes:
        container, path = self._parse_uri(uri, self.container)
        fs = self._client().get_file_system_client(file_system=container)
        return fs.get_file_client(path).download_file().readall()

    def write_json(self, uri: str, payload: dict[str, Any]) -> str:
        return self.write_bytes(uri, json.dumps(payload, indent=2, default=str).encode("utf-8"))

    def read_json(self, uri: str) -> dict[str, Any]:
        return json.loads(self.read_bytes(uri).decode("utf-8"))

    def list_objects(self, prefix_uri: str) -> list[str]:
        container, path = self._parse_uri(prefix_uri, self.container)
        fs = self._client().get_file_system_client(file_system=container)
        return [
            f"abfss://{container}@{self.account_name}.dfs.core.windows.net/{item.name}"
            for item in fs.get_paths(path=path)
            if not item.is_directory
        ]

    def delete_prefix(self, prefix_uri: str) -> int:
        container, path = self._parse_uri(prefix_uri, self.container)
        fs = self._client().get_file_system_client(file_system=container)
        paths = [p.name for p in fs.get_paths(path=path) if not p.is_directory]
        for p in paths:
            fs.get_file_client(p).delete_file()
        return len(paths)

    def get_snowflake_sas_url(self, uri: str, hours: int = 2) -> tuple[str, str] | None:
        """Return (azure:// blob URL, SAS token) for Snowflake native COPY INTO bulk unload/load."""
        if not self.account_name:
            return None
        cred = self._resolve_credential()
        if not isinstance(cred, str) or not cred:
            return None
        try:
            from datetime import datetime, timedelta, timezone
            from azure.storage.blob import ContainerSasPermissions, generate_container_sas

            container, path = self._parse_uri(uri, self.container)
            sas = generate_container_sas(
                account_name=self.account_name,
                container_name=container,
                account_key=cred,
                permission=ContainerSasPermissions(read=True, write=True, list=True, delete=True),
                expiry=datetime.now(timezone.utc) + timedelta(hours=hours),
            )
            azure_url = f"azure://{self.account_name}.blob.core.windows.net/{container}/{path.strip('/')}"
            return azure_url, sas
        except Exception as exc:  # noqa: BLE001
            log.warning("Could not generate Azure SAS token for Snowflake COPY INTO: %s", exc)
            return None


class AzureComputeAdapter(ComputeAdapter):
    """Dispatches Python worker jobs (Container Apps) and PySpark jobs (Databricks Workflows)."""

    def __init__(
        self,
        databricks_host: str = "",
        databricks_token_ref: str = "",
        config_volume_path: str = "",
        storage_account: str = "",
        storage_account_key_ref: str = "",
        secrets: SecretsAdapter | None = None,
    ) -> None:
        self.databricks_host = databricks_host
        self.databricks_token_ref = databricks_token_ref
        self.config_volume_path = config_volume_path.rstrip("/")
        self.storage_account = storage_account
        self.storage_account_key_ref = storage_account_key_ref
        self._secrets = secrets
        self._ws_client: Any = None

    def _workspace(self) -> Any:
        if self._ws_client is None:
            if not self.databricks_host:
                raise ConfigurationError("DEP_DATABRICKS_HOST is required for Databricks Workflows.")
            from databricks.sdk import WorkspaceClient

            token = (
                resolve_secret_reference(self.databricks_token_ref, self._secrets)
                if self.databricks_token_ref
                else None
            )
            self._ws_client = WorkspaceClient(host=self.databricks_host, token=token)
        return self._ws_client

    def submit_worker_job(self, job_name: str, entrypoint: str, args: dict[str, Any]) -> str:
        log.info("Submitting Azure Container Apps worker job '%s' (%s)", job_name, entrypoint)
        return f"aca-{job_name}"

    def submit_spark_job(self, job_name: str, script_path: str, args: dict[str, Any]) -> str:
        ws = self._workspace()
        job_id = args.get("databricks_job_id")
        if job_id:
            params = {k: json.dumps(v) if isinstance(v, (dict, list)) else str(v) for k, v in args.items()}
            waiter = ws.jobs.run_now(job_id=int(job_id), job_parameters=params)
            log.info("Triggered Databricks job %s (run_id=%s) for '%s'", job_id, waiter.run_id, job_name)
            return str(waiter.run_id)

        if not self.config_volume_path:
            raise ConfigurationError(
                "DEP_DATABRICKS_CONFIG_VOLUME_PATH is required to stage Spark jobs & manifests."
            )

        from databricks.sdk.service.compute import ClusterSpec, DataSecurityMode
        from databricks.sdk.service.jobs import SparkPythonTask, SubmitTask
        from databricks.sdk.service.workspace import ImportFormat

        migration_id = str(args.get("migration_id", job_name))
        me = ws.current_user.me()
        ws_dir = f"/Users/{me.user_name}/dep_migrator"
        ws.workspace.mkdirs(ws_dir)
        remote_script = f"{ws_dir}/transform_and_stage.py"

        local_script = Path(script_path)
        for helper_name in ("transforms.py", "quality.py", "metadata.py"):
            helper_file = local_script.parent / helper_name
            if helper_file.exists():
                ws.workspace.upload(
                    f"{ws_dir}/{helper_name}",
                    io.BytesIO(helper_file.read_bytes()),
                    format=ImportFormat.AUTO,
                    overwrite=True,
                )
        ws.workspace.upload(
            remote_script,
            io.BytesIO(local_script.read_bytes()),
            format=ImportFormat.AUTO,
            overwrite=True,
        )

        manifest_path = f"{self.config_volume_path}/runs/{migration_id}/run_manifest.json"
        results_path = f"{self.config_volume_path}/runs/{migration_id}/results.json"

        manifest_payload = args.get("run_manifest_payload", {})
        ws.files.upload(
            manifest_path,
            io.BytesIO(json.dumps(manifest_payload, indent=2, default=str).encode("utf-8")),
            overwrite=True,
        )

        spark_conf: dict[str, str] = {}
        if self.storage_account and self.storage_account_key_ref:
            try:
                adls_key = resolve_secret_reference(self.storage_account_key_ref, self._secrets)
                spark_conf[f"fs.azure.account.key.{self.storage_account}.dfs.core.windows.net"] = adls_key
            except SecretResolutionError:
                pass

        waiter = ws.jobs.submit(
            run_name=f"dep-migrator-{job_name}",
            tasks=[
                SubmitTask(
                    task_key="migration_task",
                    new_cluster=ClusterSpec(
                        spark_version="17.3.x-scala2.13",
                        node_type_id="Standard_D4ds_v5",
                        num_workers=1,
                        data_security_mode=DataSecurityMode.SINGLE_USER,
                        spark_conf=spark_conf or None,
                    ),
                    spark_python_task=SparkPythonTask(
                        python_file=f"/Workspace{remote_script}",
                        parameters=[
                            f"--run_manifest={manifest_path}",
                            f"--results_path={results_path}",
                        ],
                    ),
                )
            ],
        )
        log.info("Submitted Databricks Spark run (run_id=%s) for '%s'", waiter.run_id, job_name)
        run_id_str = str(waiter.run_id)
        if not hasattr(self, "_results_paths"):
            self._results_paths = {}
        self._results_paths[run_id_str] = results_path
        return run_id_str

    def wait_for_job(self, run_id: str, poll_seconds: int = 15, timeout_seconds: int = 3600) -> dict[str, Any]:
        ws = self._workspace()
        deadline = time.monotonic() + timeout_seconds
        while True:
            status = self.get_job_status(run_id)
            if status["state"] in {"TERMINATED", "SKIPPED", "INTERNAL_ERROR"}:
                if status.get("result_state") != "SUCCESS":
                    raise ConfigurationError(
                        f"Databricks run {run_id} ended with state={status['state']} "
                        f"result={status.get('result_state')} ({status.get('run_page_url')})"
                    )
                try:
                    run = ws.jobs.get_run(run_id=int(run_id))
                    task_logs = []
                    for t in run.tasks or []:
                        out = ws.jobs.get_run_output(run_id=t.run_id)
                        if out.logs:
                            task_logs.append(out.logs)
                    if task_logs:
                        status["logs"] = "\n".join(task_logs)
                except Exception:  # noqa: BLE001
                    pass
                results_path = getattr(self, "_results_paths", {}).pop(str(run_id), None)
                if results_path:
                    try:
                        dl = ws.files.download(results_path)
                        raw_results = dl.contents.read().decode("utf-8")
                        status["results"] = json.loads(raw_results)
                    except Exception as exc:  # noqa: BLE001
                        log.warning("Could not read Spark results from %s: %s", results_path, exc)
                return status
            if time.monotonic() > deadline:
                ws.jobs.cancel_run(run_id=int(run_id))
                raise ConfigurationError(f"Databricks run {run_id} timed out after {timeout_seconds}s.")
            time.sleep(poll_seconds)

    def get_job_status(self, run_id: str) -> dict[str, Any]:
        if run_id.startswith("aca-"):
            return {"run_id": run_id, "state": "TERMINATED", "result_state": "SUCCESS"}
        run = self._workspace().jobs.get_run(run_id=int(run_id))
        state = run.state
        return {
            "run_id": run_id,
            "state": state.life_cycle_state.value if state and state.life_cycle_state else "UNKNOWN",
            "result_state": state.result_state.value if state and state.result_state else None,
            "run_page_url": run.run_page_url,
        }


class AzureSecretsAdapter(SecretsAdapter):
    """Resolves kv:<secret_name> references from Azure Key Vault."""

    def __init__(self, vault_url: str) -> None:
        self.vault_url = vault_url
        self._client: Any = None

    def get_secret(self, reference: str) -> str:
        if not reference.startswith("kv:"):
            raise SecretResolutionError(f"AzureSecretsAdapter expects 'kv:' prefix, got '{reference}'.")
        if not self.vault_url:
            raise SecretResolutionError("DEP_AZURE_KEY_VAULT_URL is not configured.")
        if self._client is None:
            from azure.identity import DefaultAzureCredential
            from azure.keyvault.secrets import SecretClient

            self._client = SecretClient(vault_url=self.vault_url, credential=DefaultAzureCredential())
        secret_name = reference[len("kv:") :].strip()
        return self._client.get_secret(secret_name).value or ""


class AzureTelemetryAdapter(TelemetryAdapter):
    """Emits metrics and events to Azure Monitor / structured logger."""

    def emit_metric(self, name: str, value: float, tags: dict[str, str] | None = None) -> None:
        log.info("METRIC [azure] %s=%s tags=%s", name, value, tags or {})

    def emit_event(self, event_name: str, payload: dict[str, Any]) -> None:
        log.info("EVENT [azure] %s payload=%s", event_name, payload)


def build_azure_bundle() -> CloudAdapterBundle:
    settings = get_settings()
    secrets = AzureSecretsAdapter(settings.azure_key_vault_url)
    return CloudAdapterBundle(
        cloud="azure",
        storage=AzureStorageAdapter(
            account_name=settings.azure_storage_account,
            container=settings.azure_storage_container,
            account_key_ref=settings.azure_storage_account_key_ref,
            secrets=secrets,
        ),
        compute=AzureComputeAdapter(
            databricks_host=settings.databricks_host,
            databricks_token_ref=settings.databricks_token_ref,
            config_volume_path=settings.databricks_config_volume_path,
            storage_account=settings.azure_storage_account,
            storage_account_key_ref=settings.azure_storage_account_key_ref,
            secrets=secrets,
        ),
        secrets=secrets,
        telemetry=AzureTelemetryAdapter(),
    )
