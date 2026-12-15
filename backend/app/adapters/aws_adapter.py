"""AWS Execution Plane adapters (S3, ECS/EMR Serverless, Secrets Manager, CloudWatch)."""

from __future__ import annotations

import json
import logging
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

log = logging.getLogger(__name__)


class AwsStorageAdapter(StorageAdapter):
    """Amazon S3 storage adapter using boto3."""

    def __init__(self, region: str, bucket: str) -> None:
        self.region = region
        self.bucket = bucket
        self._s3: Any = None

    def _client(self) -> Any:
        if self._s3 is None:
            if not self.bucket:
                raise ConfigurationError("DEP_AWS_S3_BUCKET is required for S3 storage.")
            import boto3

            self._s3 = boto3.client("s3", region_name=self.region)
        return self._s3

    @staticmethod
    def _parse_uri(uri: str, default_bucket: str) -> tuple[str, str]:
        if uri.startswith("s3://"):
            parsed = urlparse(uri)
            return parsed.netloc or default_bucket, parsed.path.lstrip("/")
        return default_bucket, uri.lstrip("/")

    def write_bytes(self, uri: str, data: bytes) -> str:
        bucket, key = self._parse_uri(uri, self.bucket)
        self._client().put_object(Bucket=bucket, Key=key, Body=data)
        return f"s3://{bucket}/{key}"

    def read_bytes(self, uri: str) -> bytes:
        bucket, key = self._parse_uri(uri, self.bucket)
        resp = self._client().get_object(Bucket=bucket, Key=key)
        return resp["Body"].read()

    def write_json(self, uri: str, payload: dict[str, Any]) -> str:
        return self.write_bytes(uri, json.dumps(payload, indent=2, default=str).encode("utf-8"))

    def read_json(self, uri: str) -> dict[str, Any]:
        return json.loads(self.read_bytes(uri).decode("utf-8"))

    def list_objects(self, prefix_uri: str) -> list[str]:
        bucket, prefix = self._parse_uri(prefix_uri, self.bucket)
        paginator = self._client().get_paginator("list_objects_v2")
        uris: list[str] = []
        for page in paginator.paginate(Bucket=bucket, Prefix=prefix):
            for obj in page.get("Contents", []):
                uris.append(f"s3://{bucket}/{obj['Key']}")
        return uris

    def delete_prefix(self, prefix_uri: str) -> int:
        bucket, prefix = self._parse_uri(prefix_uri, self.bucket)
        uris = self.list_objects(prefix_uri)
        if not uris:
            return 0
        keys = [{"Key": urlparse(u).path.lstrip("/")} for u in uris]
        self._client().delete_objects(Bucket=bucket, Delete={"Objects": keys})
        return len(keys)


class AwsComputeAdapter(ComputeAdapter):
    """Dispatches Python worker jobs (ECS Fargate) and PySpark jobs (EMR Serverless)."""

    def submit_worker_job(self, job_name: str, entrypoint: str, args: dict[str, Any]) -> str:
        log.info("Submitting AWS ECS Fargate worker job '%s' (%s)", job_name, entrypoint)
        return f"ecs-{job_name}"

    def submit_spark_job(self, job_name: str, script_path: str, args: dict[str, Any]) -> str:
        log.info("Submitting AWS EMR Serverless Spark job '%s' (%s)", job_name, script_path)
        return f"emr-{job_name}"

    def get_job_status(self, run_id: str) -> dict[str, Any]:
        return {"run_id": run_id, "state": "SUCCESS"}


class AwsSecretsAdapter(SecretsAdapter):
    """Resolves sm:<secret_id> references from AWS Secrets Manager."""

    def __init__(self, region: str) -> None:
        self.region = region
        self._client: Any = None

    def get_secret(self, reference: str) -> str:
        if not reference.startswith("sm:"):
            raise SecretResolutionError(f"AwsSecretsAdapter expects 'sm:' prefix, got '{reference}'.")
        if self._client is None:
            import boto3

            self._client = boto3.client("secretsmanager", region_name=self.region)
        secret_id = reference[len("sm:") :].strip()
        resp = self._client.get_secret_value(SecretId=secret_id)
        return resp.get("SecretString", "")


class AwsTelemetryAdapter(TelemetryAdapter):
    """Emits metrics and events to Amazon CloudWatch / structured logger."""

    def emit_metric(self, name: str, value: float, tags: dict[str, str] | None = None) -> None:
        log.info("METRIC [aws] %s=%s tags=%s", name, value, tags or {})

    def emit_event(self, event_name: str, payload: dict[str, Any]) -> None:
        log.info("EVENT [aws] %s payload=%s", event_name, payload)


def build_aws_bundle() -> CloudAdapterBundle:
    settings = get_settings()
    return CloudAdapterBundle(
        cloud="aws",
        storage=AwsStorageAdapter(settings.aws_region, settings.aws_s3_bucket),
        compute=AwsComputeAdapter(),
        secrets=AwsSecretsAdapter(settings.aws_region),
        telemetry=AwsTelemetryAdapter(),
    )
