"""Snowflake DestinationConnector implementation."""

from __future__ import annotations

import os
import tempfile
from typing import Any

from backend.app.adapters.base import SecretsAdapter, StorageAdapter
from backend.app.connectors.base import (
    ConnectorCapabilities,
    DestinationConnector,
    LoadResult,
)
from backend.app.connectors.snowflake.capabilities import SNOWFLAKE_CAPABILITIES
from backend.app.connectors.snowflake.loader import (
    build_copy_into_snowflake_sql,
    create_schema_sql,
    create_table_sql,
)
from backend.app.core.exceptions import ConnectorError
from backend.app.core.security import resolve_secret_reference


class SnowflakeDestinationConnector(DestinationConnector):
    """DestinationConnector for Snowflake using PUT + COPY INTO."""

    system_name = "snowflake"

    def __init__(self) -> None:
        self._conn: Any = None
        self._config: dict[str, Any] = {}

    def connect(self, config: dict[str, Any], secrets: SecretsAdapter | None = None) -> None:
        try:
            import snowflake.connector
        except ImportError as exc:
            raise ConnectorError("snowflake-connector-python is not installed.") from exc

        password = (
            resolve_secret_reference(config["password"], secrets)
            if config.get("password")
            else None
        )
        self._config = config
        try:
            connect_kwargs: dict[str, Any] = {
                "account": config["account"],
                "user": config["user"],
                "password": password,
                "warehouse": config.get("warehouse"),
                "database": config.get("database"),
                "schema": config.get("schema"),
                "role": config.get("role"),
            }
            if config.get("authenticator"):
                connect_kwargs["authenticator"] = config["authenticator"]
            self._conn = snowflake.connector.connect(**connect_kwargs)
            with self._conn.cursor() as cur:
                cur.execute("SELECT 1")
        except Exception as exc:
            raise ConnectorError(f"Failed to connect to Snowflake: {exc}") from exc

    def close(self) -> None:
        if self._conn is not None:
            self._conn.close()
            self._conn = None

    def get_capabilities(self) -> ConnectorCapabilities:
        return SNOWFLAKE_CAPABILITIES

    def _require_conn(self) -> Any:
        if self._conn is None:
            raise ConnectorError("SnowflakeDestinationConnector is not connected.")
        return self._conn

    def _execute_sql(self, statement: str) -> list[tuple[Any, ...]]:
        conn = self._require_conn()
        try:
            with conn.cursor() as cur:
                cur.execute(statement)
                return list(cur.fetchall()) if cur.description else []
        except Exception as exc:
            raise ConnectorError(f"Snowflake SQL failed: {exc}") from exc

    def create_target_objects(self, objects: list[dict[str, Any]]) -> list[str]:
        created: list[str] = []
        for obj in objects:
            obj_type = obj.get("object_type")
            if obj_type == "schema":
                db_name, schema_name = obj["target_fqn"].split(".", 1)
                self._execute_sql(f'CREATE DATABASE IF NOT EXISTS "{db_name.upper()}"')
                self._execute_sql(create_schema_sql(db_name, schema_name))
                created.append(obj["target_fqn"])
            elif obj_type == "table":
                cols = obj.get("target_schema", {}).get("columns", [])
                self._execute_sql(create_table_sql(obj["target_fqn"], cols))
                created.append(obj["target_fqn"])
        return created

    def load_data(
        self,
        target_fqn: str,
        staging_uris: list[str],
        storage: StorageAdapter,
    ) -> LoadResult:
        parts = [p.upper() for p in target_fqn.split(".")]
        if len(parts) == 3:
            stage_ref = f'@{parts[0]}.{parts[1]}.%{parts[2]}'
        elif len(parts) == 2:
            stage_ref = f'@{parts[0]}.%{parts[1]}'
        else:
            stage_ref = f'@%{parts[0]}'
        total_loaded = 0
        quoted_fqn = ".".join(f'"{p}"' for p in parts)
        table_columns: list[tuple[str, str]] = []
        try:
            for row in self._execute_sql(f"DESCRIBE TABLE {quoted_fqn}"):
                if row and len(row) >= 2:
                    table_columns.append((str(row[0]), str(row[1])))
        except Exception:
            table_columns = []

        for uri in staging_uris:
            # GB-scale path: native Snowflake COPY INTO from ADLS via short-lived SAS token
            has_complex = any(
                dt.upper().startswith(("OBJECT", "ARRAY", "VARIANT", "VECTOR"))
                for _, dt in table_columns
            )
            if not has_complex and hasattr(storage, "get_snowflake_sas_url"):
                sas_info = storage.get_snowflake_sas_url(uri)
                if sas_info:
                    azure_url, sas_token = sas_info
                    copy_sql = (
                        f"COPY INTO {quoted_fqn}\n"
                        f"FROM '{azure_url}/'\n"
                        f"CREDENTIALS = (AZURE_SAS_TOKEN = '{sas_token}')\n"
                        f"PATTERN = '.*[.]parquet'\n"
                        f"FILE_FORMAT = (TYPE = PARQUET)\n"
                        f"MATCH_BY_COLUMN_NAME = CASE_INSENSITIVE"
                    )
                    rows = self._execute_sql(copy_sql)
                    if rows and len(rows[0]) > 3:
                        try:
                            total_loaded += int(rows[0][3])
                        except (TypeError, ValueError):
                            pass
                    continue

            file_uris = (
                [p for p in storage.list_objects(uri) if p.lower().endswith(".parquet")]
                if not uri.lower().endswith(".parquet")
                else [uri]
            )
            for file_uri in file_uris:
                data = storage.read_bytes(file_uri)
                filename = file_uri.rsplit("/", 1)[-1]
                if not filename.lower().endswith(".parquet"):
                    filename = f"{filename}.parquet"
                with tempfile.TemporaryDirectory() as tmpdir:
                    local_path = os.path.join(tmpdir, filename)
                    with open(local_path, "wb") as f:
                        f.write(data)
                    safe_path = local_path.replace("\\", "/")
                    self._execute_sql(
                        f"PUT 'file://{safe_path}' {stage_ref} AUTO_COMPRESS=FALSE OVERWRITE=TRUE"
                    )
                rows = self._execute_sql(
                    build_copy_into_snowflake_sql(
                        target_fqn,
                        f"{stage_ref}/{filename}",
                        table_columns=table_columns or None,
                    )
                )
                if rows and len(rows[0]) > 3:
                    try:
                        total_loaded += int(rows[0][3])
                    except (TypeError, ValueError):
                        pass

        return LoadResult(table_fqn=target_fqn, loaded_rows=total_loaded, loaded_files=staging_uris)

    def compute_validation_metrics(
        self, table_fqn: str, checks: list[str], columns: list[dict[str, Any]] | None = None
    ) -> dict[str, Any]:
        parts = table_fqn.split(".")
        quoted_fqn = ".".join(f'"{p.upper()}"' for p in parts)
        metrics: dict[str, Any] = {"table_fqn": table_fqn}
        if "row_count" in checks:
            rows = self._execute_sql(f"SELECT COUNT(*) FROM {quoted_fqn}")
            metrics["row_count"] = int(rows[0][0]) if rows else 0
        if "schema" in checks:
            desc = self._execute_sql(f"DESCRIBE TABLE {quoted_fqn}")
            metrics["columns"] = [str(r[0]).lower() for r in desc if r and r[0]]
        return metrics
