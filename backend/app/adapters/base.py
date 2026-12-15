"""Abstract interfaces for the Cloud-Agnostic Adapter Layer (AWS & Azure)."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any

from backend.app.core.exceptions import ConfigurationError


class StorageAdapter(ABC):
    """Intermediate object storage interface (S3 / ADLS Gen2)."""

    @abstractmethod
    def write_bytes(self, uri: str, data: bytes) -> str:
        """Write raw bytes to object storage and return the canonical URI."""

    @abstractmethod
    def read_bytes(self, uri: str) -> bytes:
        """Read raw bytes from object storage."""

    @abstractmethod
    def write_json(self, uri: str, payload: dict[str, Any]) -> str:
        """Serialize a JSON document (e.g., manifest.json) to object storage."""

    @abstractmethod
    def read_json(self, uri: str) -> dict[str, Any]:
        """Read and parse a JSON document from object storage."""

    @abstractmethod
    def list_objects(self, prefix_uri: str) -> list[str]:
        """List object URIs under a given prefix."""

    @abstractmethod
    def delete_prefix(self, prefix_uri: str) -> int:
        """Delete all objects under a prefix and return count deleted."""


class ComputeAdapter(ABC):
    """Distributed worker and PySpark job submission interface."""

    @abstractmethod
    def submit_worker_job(self, job_name: str, entrypoint: str, args: dict[str, Any]) -> str:
        """Submit a containerized Python worker job and return its run ID."""

    @abstractmethod
    def submit_spark_job(self, job_name: str, script_path: str, args: dict[str, Any]) -> str:
        """Submit a PySpark job (EMR Serverless / Databricks Jobs) and return its run ID."""

    @abstractmethod
    def get_job_status(self, run_id: str) -> dict[str, Any]:
        """Query the execution status of a submitted job."""


class SecretsAdapter(ABC):
    """Cloud secret manager interface (Secrets Manager / Key Vault)."""

    @abstractmethod
    def get_secret(self, reference: str) -> str:
        """Resolve a cloud secret reference to its plaintext value."""


class TelemetryAdapter(ABC):
    """Metrics and structured logging sink (CloudWatch / Azure Monitor)."""

    @abstractmethod
    def emit_metric(self, name: str, value: float, tags: dict[str, str] | None = None) -> None:
        """Emit a numeric metric."""

    @abstractmethod
    def emit_event(self, event_name: str, payload: dict[str, Any]) -> None:
        """Emit a structured operational event."""


@dataclass(frozen=True)
class CloudAdapterBundle:
    cloud: str
    storage: StorageAdapter
    compute: ComputeAdapter
    secrets: SecretsAdapter
    telemetry: TelemetryAdapter


def get_cloud_adapters(cloud_target: str) -> CloudAdapterBundle:
    """Factory returning the CloudAdapterBundle for 'aws' or 'azure'."""
    target = cloud_target.lower().strip()
    if target == "azure":
        from backend.app.adapters.azure_adapter import build_azure_bundle

        return build_azure_bundle()
    if target == "aws":
        from backend.app.adapters.aws_adapter import build_aws_bundle

        return build_aws_bundle()
    raise ConfigurationError(f"Unsupported cloud_target '{cloud_target}'. Expected 'aws' or 'azure'.")
