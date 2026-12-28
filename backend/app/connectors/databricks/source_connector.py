"""Databricks SourceConnector implementation (Unity Catalog + Delta Lake)."""

from __future__ import annotations

from typing import Any

from backend.app.adapters.base import SecretsAdapter, StorageAdapter
from backend.app.connectors.base import (
    ColumnMetadata,
    ConnectorCapabilities,
    DiscoveryResult,
    ExtractResult,
    PartitionSpec,
    SourceConnector,
    TableMetadata,
    ViewMetadata,
)
from backend.app.connectors.databricks.capabilities import DATABRICKS_CAPABILITIES
from backend.app.connectors.databricks.extractor import (
    build_partition_query,
    rows_to_parquet_bytes,
)
from backend.app.core.exceptions import ConnectorError
from backend.app.core.security import resolve_secret_reference


class DatabricksSourceConnector(SourceConnector):
    """SourceConnector for Azure Databricks (Unity Catalog + Delta Lake)."""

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

    def _execute_sql(self, statement: str) -> tuple[list[str], list[list[Any]]]:
        if self._client is None:
            raise ConnectorError("DatabricksSourceConnector is not connected.")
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
        cols: list[str] = []
        if resp.manifest and resp.manifest.schema and resp.manifest.schema.columns:
            cols = [c.name for c in resp.manifest.schema.columns if c.name]
        rows = list(resp.result.data_array) if (resp.result and resp.result.data_array) else []
        return cols, rows

    def get_capabilities(self) -> ConnectorCapabilities:
        return DATABRICKS_CAPABILITIES

    def discover(self, scope: dict[str, Any]) -> DiscoveryResult:
        catalog = scope.get("catalog") or scope.get("database") or self._config.get("catalog")
        if not catalog:
            raise ConnectorError("Discovery scope must specify a Databricks 'catalog' (or 'database').")
        schemas_filter: list[str] = [s.lower() for s in scope.get("schemas", [])]
        tables_filter: set[str] = {t.lower() for t in scope.get("tables", [])}

        tables_map: dict[str, TableMetadata] = {}
        views: list[ViewMetadata] = []
        discovered_schemas: set[str] = set()

        if not schemas_filter:
            _, schema_rows = self._execute_sql(f"SHOW SCHEMAS IN `{catalog}`")
            schemas_filter = [
                str(r[0]).lower()
                for r in schema_rows
                if r and r[0] and str(r[0]).lower() != "information_schema"
            ]

        for sch in schemas_filter:
            discovered_schemas.add(sch)
            _, tbl_rows = self._execute_sql(
                f"SELECT table_name, table_type "
                f"FROM `{catalog}`.information_schema.tables "
                f"WHERE table_schema = '{sch}'"
            )
            for row in tbl_rows:
                if not row or len(row) < 2:
                    continue
                tname, ttype = str(row[0]), str(row[1]).upper()
                if tables_filter and tname.lower() not in tables_filter:
                    continue
                fqn = f"{catalog}.{sch}.{tname}"
                if "VIEW" in ttype:
                    _, vrows = self._execute_sql(
                        f"SELECT view_definition FROM `{catalog}`.information_schema.views "
                        f"WHERE table_schema = '{sch}' AND table_name = '{tname}'"
                    )
                    vdef = str(vrows[0][0]) if (vrows and vrows[0] and vrows[0][0]) else ""
                    views.append(
                        ViewMetadata(
                            database=catalog,
                            schema=sch,
                            name=tname,
                            definition_sql=vdef,
                        )
                    )
                else:
                    size_bytes = 0
                    row_count = 0
                    try:
                        detail_cols, detail_rows = self._execute_sql(f"DESCRIBE DETAIL `{catalog}`.`{sch}`.`{tname}`")
                        if detail_rows and detail_cols:
                            col_idx = {c.lower(): i for i, c in enumerate(detail_cols)}
                            if "sizeinbytes" in col_idx and detail_rows[0][col_idx["sizeinbytes"]] is not None:
                                size_bytes = int(detail_rows[0][col_idx["sizeinbytes"]])
                    except Exception:
                        pass
                    try:
                        _, cnt_rows = self._execute_sql(f"SELECT COUNT(*) FROM `{catalog}`.`{sch}`.`{tname}`")
                        if cnt_rows and cnt_rows[0] and cnt_rows[0][0] is not None:
                            row_count = int(cnt_rows[0][0])
                    except Exception:
                        pass
                    tables_map[fqn] = TableMetadata(
                        database=catalog,
                        schema=sch,
                        name=tname,
                        row_count=row_count,
                        size_bytes=size_bytes,
                    )

            _, col_rows = self._execute_sql(
                f"SELECT table_name, column_name, data_type, is_nullable, column_default, "
                f"numeric_precision, numeric_scale, comment "
                f"FROM `{catalog}`.information_schema.columns "
                f"WHERE table_schema = '{sch}' ORDER BY ordinal_position"
            )
            for row in col_rows:
                if not row or len(row) < 4:
                    continue
                tname = str(row[0])
                fqn = f"{catalog}.{sch}.{tname}"
                if fqn in tables_map:
                    tables_map[fqn].columns.append(
                        ColumnMetadata(
                            name=str(row[1]),
                            data_type=str(row[2]),
                            nullable=(str(row[3]).upper() == "YES"),
                            default=row[4] if len(row) > 4 else None,
                            precision=int(row[5]) if (len(row) > 5 and row[5] is not None) else None,
                            scale=int(row[6]) if (len(row) > 6 and row[6] is not None) else None,
                            comment=row[7] if len(row) > 7 else None,
                        )
                    )

        return DiscoveryResult(
            databases=[catalog],
            schemas=sorted(discovered_schemas),
            tables=list(tables_map.values()),
            views=views,
        )

    def extract_metadata(self, scope: dict[str, Any]) -> dict[str, Any]:
        discovery = self.discover(scope)
        catalog = discovery.databases[0] if discovery.databases else ""
        code_objects: list[dict[str, Any]] = []

        if catalog:
            for sch in discovery.schemas:
                # Functions & Procedures (Unity Catalog routines)
                try:
                    _, routine_rows = self._execute_sql(
                        f"SELECT routine_name, routine_type, routine_definition, data_type, specific_name "
                        f"FROM `{catalog}`.information_schema.routines "
                        f"WHERE routine_schema = '{sch}'"
                    )
                    for row in routine_rows:
                        if not row or len(row) < 2:
                            continue
                        rname = str(row[0])
                        rtype = "procedure" if str(row[1]).upper() == "PROCEDURE" else "function"
                        rdef = str(row[2] or "") if len(row) > 2 else ""
                        ret_type = str(row[3] or "") if len(row) > 3 else ""
                        specific_name = str(row[4] or rname) if len(row) > 4 else rname
                        arg_signature = "()"
                        try:
                            _, parameter_rows = self._execute_sql(
                                f"SELECT parameter_name, data_type "
                                f"FROM `{catalog}`.information_schema.parameters "
                                f"WHERE specific_schema = '{sch}' AND specific_name = '{specific_name}' "
                                f"AND parameter_mode IN ('IN', 'INOUT') "
                                f"ORDER BY ordinal_position"
                            )
                            parameters = [
                                f"{str(param[0])} {str(param[1])}"
                                for param in parameter_rows
                                if param and len(param) > 1 and param[0]
                            ]
                            arg_signature = f"({', '.join(parameters)})"
                        except Exception:  # noqa: BLE001 - routines can be visible without parameter metadata
                            pass
                        code_objects.append(
                            {
                                "object_type": rtype,
                                "fqn": f"{catalog}.{sch}.{rname}",
                                "source_sql": rdef,
                                "raw": {
                                    "data_type": ret_type,
                                    "body": rdef,
                                    "argument_signature": arg_signature,
                                    "language": "SQL",
                                },
                            }
                        )
                except Exception:  # noqa: BLE001
                    pass

                # Primary Keys & Foreign Keys
                try:
                    _, c_rows = self._execute_sql(
                        f"SELECT tc.table_name, tc.constraint_name, tc.constraint_type, kcu.column_name "
                        f"FROM `{catalog}`.information_schema.table_constraints tc "
                        f"LEFT JOIN `{catalog}`.information_schema.key_column_usage kcu "
                        f"  ON tc.constraint_name = kcu.constraint_name "
                        f" AND tc.table_schema = kcu.table_schema "
                        f" AND tc.table_name = kcu.table_name "
                        f"WHERE tc.table_schema = '{sch}' "
                        f"  AND tc.constraint_type IN ('PRIMARY KEY', 'FOREIGN KEY')"
                    )
                    for row in c_rows:
                        if not row or len(row) < 4:
                            continue
                        tname, cname, ctype, col_name = str(row[0]), str(row[1]), str(row[2]).upper(), str(row[3] or "")
                        obj_type = "primary_key" if ctype == "PRIMARY KEY" else "foreign_key"
                        code_objects.append(
                            {
                                "object_type": obj_type,
                                "fqn": f"{catalog}.{sch}.{tname}.{cname}",
                                "raw": {
                                    "table_fqn": f"{catalog}.{sch}.{tname}",
                                    "column": col_name,
                                    "constraint_name": cname,
                                },
                            }
                        )
                except Exception:  # noqa: BLE001
                    pass

        return {
            "databases": discovery.databases,
            "schemas": discovery.schemas,
            "tables": [
                {
                    "database": t.database,
                    "schema": t.schema,
                    "name": t.name,
                    "fqn": t.fqn,
                    "row_count": t.row_count,
                    "size_bytes": t.size_bytes,
                    "primary_keys": t.primary_keys,
                    "foreign_keys": t.foreign_keys,
                    "columns": [
                        {
                            "name": c.name,
                            "data_type": c.data_type,
                            "nullable": c.nullable,
                            "default": c.default,
                            "precision": c.precision,
                            "scale": c.scale,
                            "comment": c.comment,
                        }
                        for c in t.columns
                    ],
                }
                for t in discovery.tables
            ],
            "views": [
                {
                    "database": v.database,
                    "schema": v.schema,
                    "name": v.name,
                    "fqn": v.fqn,
                    "definition_sql": v.definition_sql,
                }
                for v in discovery.views
            ],
            "code_objects": code_objects,
        }

    def extract_data(
        self,
        table: TableMetadata,
        partition: PartitionSpec,
        staging_prefix: str,
        storage: StorageAdapter,
    ) -> ExtractResult:
        sql = build_partition_query(table, partition)
        cols, rows = self._execute_sql(sql)
        if not cols:
            cols = [c.name for c in table.columns]
        data, checksum = rows_to_parquet_bytes(cols, rows)
        path = f"{staging_prefix.rstrip('/')}/{table.fqn.replace('.', '/')}/partition-{partition.partition_index:04d}.parquet"
        uri = storage.write_bytes(path, data)
        return ExtractResult(
            table_fqn=table.fqn,
            partition_index=partition.partition_index,
            staging_uri=uri,
            row_count=len(rows),
            checksum=checksum,
        )

    def get_changes(self, table_fqn: str, watermark: str | None) -> list[dict[str, Any]]:
        if not watermark:
            cols, rows = self._execute_sql(f"SELECT * FROM {table_fqn}")
        else:
            cols, rows = self._execute_sql(
                f"SELECT * FROM {table_fqn} WHERE _updated_at > '{watermark}'"
            )
        return [dict(zip(cols, r)) for r in rows]

    def compute_validation_metrics(self, table_fqn: str, checks: list[str]) -> dict[str, Any]:
        metrics: dict[str, Any] = {"table_fqn": table_fqn}
        if "row_count" in checks:
            _, rows = self._execute_sql(f"SELECT COUNT(*) FROM {table_fqn}")
            metrics["row_count"] = int(rows[0][0]) if rows else 0
        if "schema" in checks:
            _, desc = self._execute_sql(f"DESCRIBE TABLE {table_fqn}")
            metrics["columns"] = [
                str(r[0]).lower()
                for r in desc
                if r and r[0] and not str(r[0]).startswith("#")
            ]
        return metrics
