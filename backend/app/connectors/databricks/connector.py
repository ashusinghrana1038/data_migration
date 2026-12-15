"""Databricks DestinationConnector implementation."""

from __future__ import annotations

from typing import Any

from backend.app.adapters.base import SecretsAdapter, StorageAdapter
from backend.app.connectors.base import (
    ConnectorCapabilities,
    DestinationConnector,
    LoadResult,
)
from backend.app.connectors.databricks.capabilities import DATABRICKS_CAPABILITIES
from backend.app.connectors.databricks.loader import build_copy_into_delta_sql
from backend.app.connectors.databricks.metadata_queries import (
    add_primary_key_sql,
    create_schema_sql,
    create_table_sql,
    create_view_sql,
)
from backend.app.core.exceptions import ConnectorError
from backend.app.core.security import resolve_secret_reference


class DatabricksDestinationConnector(DestinationConnector):
    """DestinationConnector for Azure Databricks (Unity Catalog + Delta Lake)."""

    system_name = "databricks"

    def __init__(self) -> None:
        self._client: Any = None
        self._warehouse_id: str = ""
        self._config: dict[str, Any] = {}

    def connect(self, config: dict[str, Any], secrets: SecretsAdapter | None = None) -> None:
        try:
            from databricks.sdk import WorkspaceClient
        except ImportError as exc:
            raise ConnectorError("databricks-sdk is not installed.") from exc

        token = (
            resolve_secret_reference(config["token"], secrets) if config.get("token") else None
        )
        self._config = config
        self._warehouse_id = config.get("sql_warehouse_id", "")
        try:
            self._client = WorkspaceClient(host=config["host"], token=token)
            self._client.current_user.me()
        except Exception as exc:
            raise ConnectorError(f"Failed to connect to Databricks: {exc}") from exc

    def _execute_sql(self, statement: str) -> list[list[Any]]:
        if self._client is None:
            raise ConnectorError("DatabricksDestinationConnector is not connected.")
        if not self._warehouse_id:
            raise ConnectorError("Databricks 'sql_warehouse_id' is required for SQL execution.")
        resp = self._client.statement_execution.execute_statement(
            warehouse_id=self._warehouse_id,
            statement=statement,
            wait_timeout="50s",
        )
        if resp.status and resp.status.state and str(resp.status.state.value) == "FAILED":
            err = resp.status.error.message if resp.status.error else "Unknown SQL error"
            raise ConnectorError(f"Databricks SQL failed: {err}")
        if resp.result and resp.result.data_array:
            return resp.result.data_array
        return []

    def get_capabilities(self) -> ConnectorCapabilities:
        return DATABRICKS_CAPABILITIES

    def create_target_objects(self, objects: list[dict[str, Any]]) -> list[str]:
        created: list[str] = []
        for obj in objects:
            obj_type = obj.get("object_type")
            if obj_type == "schema":
                catalog, schema = obj["target_fqn"].split(".", 1)
                self._execute_sql(create_schema_sql(catalog, schema))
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
        total_loaded = 0
        for uri in staging_uris:
            rows = self._execute_sql(build_copy_into_delta_sql(target_fqn, uri))
            if rows and rows[0]:
                try:
                    total_loaded += int(rows[0][0])
                except (TypeError, ValueError):
                    pass
        return LoadResult(table_fqn=target_fqn, loaded_rows=total_loaded, loaded_files=staging_uris)

    def apply_metadata(self, deferred_objects: list[dict[str, Any]]) -> list[dict[str, Any]]:
        outcomes: list[dict[str, Any]] = []
        for obj in deferred_objects:
            obj_type = obj.get("object_type")
            target_fqn = obj["target_fqn"]
            if obj_type == "view" and obj.get("translated_sql"):
                self._execute_sql(create_view_sql(target_fqn, obj["translated_sql"]))
                outcomes.append({"target_fqn": target_fqn, "status": "APPLIED"})
            elif obj_type == "constraint" and obj.get("columns"):
                self._execute_sql(
                    add_primary_key_sql(target_fqn, obj["name"], obj["columns"])
                )
                outcomes.append({"target_fqn": target_fqn, "status": "APPLIED"})
            elif obj.get("statements"):
                for stmt in obj["statements"]:
                    self._execute_sql(stmt)
                outcomes.append({"target_fqn": target_fqn, "status": "APPLIED"})
        return outcomes

    def compute_validation_metrics(
        self, table_fqn: str, checks: list[str], columns: list[dict[str, Any]] | None = None
    ) -> dict[str, Any]:
        metrics: dict[str, Any] = {"table_fqn": table_fqn}
        col_names = [c["name"] for c in (columns or [])][:5]
        if "row_count" in checks:
            rows = self._execute_sql(f"SELECT COUNT(*) FROM {table_fqn}")
            metrics["row_count"] = int(rows[0][0]) if rows else 0
        if "schema" in checks:
            desc = self._execute_sql(f"DESCRIBE TABLE {table_fqn}")
            metrics["columns"] = [
                str(r[0]).lower()
                for r in desc
                if r and r[0] and not str(r[0]).startswith("#")
            ]
        if "null_count" in checks and col_names:
            null_exprs = ", ".join(
                f"SUM(CASE WHEN `{c}` IS NULL THEN 1 ELSE 0 END)" for c in col_names
            )
            rows = self._execute_sql(f"SELECT {null_exprs} FROM {table_fqn}")
            row = rows[0] if rows else []
            metrics["null_counts"] = {
                c.lower(): int(val or 0) for c, val in zip(col_names, row)
            }
        if "aggregate" in checks and columns:
            num_cols = [
                c["name"]
                for c in columns
                if str(c.get("canonical_type", "")).upper() in {"INTEGER", "BIGINT", "DECIMAL", "DOUBLE", "FLOAT"}
            ][:3]
            if num_cols:
                agg_exprs = ", ".join(f"SUM(`{c}`), MIN(`{c}`), MAX(`{c}`)" for c in num_cols)
                rows = self._execute_sql(f"SELECT {agg_exprs} FROM {table_fqn}")
                row = rows[0] if rows else []
                aggs: dict[str, dict[str, str]] = {}
                for idx, c in enumerate(num_cols):
                    base = idx * 3
                    if base + 2 < len(row):
                        aggs[c.lower()] = {
                            "sum": str(row[base]) if row[base] is not None else "0",
                            "min": str(row[base + 1]) if row[base + 1] is not None else "None",
                            "max": str(row[base + 2]) if row[base + 2] is not None else "None",
                        }
                metrics["aggregates"] = aggs
        return metrics

    def merge_changes(
        self,
        target_fqn: str,
        staging_uri: str,
        pk_columns: list[str],
        rows: list[dict[str, Any]] | None = None,
    ) -> None:
        """Apply incremental delta into target Delta table using MERGE INTO."""
        if rows:
            def _sql_lit(v: Any) -> str:
                if v is None:
                    return "NULL"
                if isinstance(v, bool):
                    return "TRUE" if v else "FALSE"
                if isinstance(v, (int, float)):
                    return str(v)
                if isinstance(v, (dict, list)):
                    import json
                    escaped = json.dumps(v).replace("'", "''")
                    return f"PARSE_JSON('{escaped}')"
                escaped = str(v).replace("'", "''")
                return f"'{escaped}'"

            cols = [k.lower() for k in rows[0].keys()]
            select_rows = [
                "SELECT " + ", ".join(f"{_sql_lit(r[orig_k])} AS `{orig_k.lower()}`" for orig_k in r.keys())
                for r in rows
            ]
            source_sql = " UNION ALL ".join(select_rows)
            if not pk_columns:
                self._execute_sql(f"INSERT INTO {target_fqn} ({', '.join(f'`{c}`' for c in cols)}) {source_sql}")
                return
            on_expr = " AND ".join(f"t.`{c}` = s.`{c}`" for c in pk_columns)
            self._execute_sql(
                f"MERGE INTO {target_fqn} AS t USING ({source_sql}) AS s ON {on_expr} "
                f"WHEN MATCHED THEN UPDATE SET * "
                f"WHEN NOT MATCHED THEN INSERT *"
            )
            return

        if not pk_columns:
            self._execute_sql(
                f"COPY INTO {target_fqn} FROM '{staging_uri}' FILEFORMAT = PARQUET"
            )
            return

        tmp_view = f"cdc_delta_{abs(hash(staging_uri)) % 10_000_000}"
        on_expr = " AND ".join(f"t.`{c}` = s.`{c}`" for c in pk_columns)
        self._execute_sql(
            f"CREATE OR REPLACE TEMP VIEW {tmp_view} AS SELECT * FROM parquet.`{staging_uri}`"
        )
        self._execute_sql(
            f"MERGE INTO {target_fqn} AS t USING {tmp_view} AS s ON {on_expr} "
            f"WHEN MATCHED THEN UPDATE SET * "
            f"WHEN NOT MATCHED THEN INSERT *"
        )
