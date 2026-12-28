"""Snowflake SourceConnector implementation."""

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
from backend.app.connectors.snowflake.capabilities import SNOWFLAKE_CAPABILITIES
from backend.app.connectors.snowflake.extractor import (
    build_partition_query,
    write_arrow_table_to_parquet,
)
from backend.app.connectors.snowflake.metadata_queries import (
    list_columns_sql,
    list_functions_sql,
    list_procedures_sql,
    list_tables_sql,
    list_views_sql,
    show_objects_sql,
)
from backend.app.core.exceptions import ConnectorError
from backend.app.core.security import resolve_secret_reference


class SnowflakeSourceConnector(SourceConnector):
    """SourceConnector for Snowflake using snowflake-connector-python."""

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
            raise ConnectorError("SnowflakeSourceConnector is not connected.")
        return self._conn

    def discover(self, scope: dict[str, Any]) -> DiscoveryResult:
        conn = self._require_conn()
        database = scope.get("database") or self._config.get("database")
        if not database:
            raise ConnectorError("Discovery scope must specify a Snowflake 'database'.")
        schemas_filter: list[str] = [s.upper() for s in scope.get("schemas", [])]
        tables_filter: set[str] = {t.upper() for t in scope.get("tables", [])}

        tables_map: dict[str, TableMetadata] = {}
        views: list[ViewMetadata] = []
        discovered_schemas: set[str] = set()

        with conn.cursor() as cur:
            target_schemas = schemas_filter or [None]
            for sch in target_schemas:
                cur.execute(list_tables_sql(database, sch))
                for db_name, sch_name, tbl_name, row_count, size_bytes in cur.fetchall():
                    if tables_filter and tbl_name.upper() not in tables_filter:
                        continue
                    discovered_schemas.add(sch_name)
                    fqn = f"{db_name}.{sch_name}.{tbl_name}"
                    tables_map[fqn] = TableMetadata(
                        database=db_name,
                        schema=sch_name,
                        name=tbl_name,
                        row_count=int(row_count or 0),
                        size_bytes=int(size_bytes or 0),
                    )

                cur.execute(list_columns_sql(database, sch))
                for (
                    sch_name,
                    tbl_name,
                    col_name,
                    data_type,
                    is_nullable,
                    default,
                    precision,
                    scale,
                    comment,
                ) in cur.fetchall():
                    fqn = f"{database}.{sch_name}.{tbl_name}"
                    if fqn in tables_map:
                        tables_map[fqn].columns.append(
                            ColumnMetadata(
                                name=col_name,
                                data_type=data_type,
                                nullable=(str(is_nullable).upper() == "YES"),
                                default=default,
                                precision=precision,
                                scale=scale,
                                comment=comment,
                            )
                        )

                cur.execute(list_views_sql(database, sch))
                for db_name, sch_name, view_name, view_def in cur.fetchall():
                    discovered_schemas.add(sch_name)
                    views.append(
                        ViewMetadata(
                            database=db_name,
                            schema=sch_name,
                            name=view_name,
                            definition_sql=view_def or "",
                        )
                    )

        return DiscoveryResult(
            databases=[database],
            schemas=sorted(discovered_schemas),
            tables=list(tables_map.values()),
            views=views,
        )

    def extract_metadata(self, scope: dict[str, Any]) -> dict[str, Any]:
        result = self.discover(scope)
        conn = self._require_conn()
        database = scope.get("database") or self._config.get("database")
        schemas_filter: list[str] = [s.upper() for s in scope.get("schemas", [])]
        target_schemas = schemas_filter or result.schemas or [None]

        extra_objects: list[dict[str, Any]] = []
        show_targets = [
            ("SEQUENCES", "sequence"),
            ("STREAMS", "stream"),
            ("TASKS", "task"),
            ("PIPES", "pipe"),
            ("STAGES", "stage"),
            ("FILE FORMATS", "file_format"),
            ("MASKING POLICIES", "masking_policy"),
            ("ROW ACCESS POLICIES", "row_access_policy"),
            ("TAGS", "tag"),
        ]
        with conn.cursor() as cur:
            for sch in target_schemas:
                try:
                    cur.execute(list_functions_sql(database, sch))
                    for sch_name, fn_name, arg_sig, ret_type, lang, fn_def in cur.fetchall():
                        extra_objects.append(
                            {
                                "object_type": "function",
                                "fqn": f"{database}.{sch_name}.{fn_name}",
                                "raw": {
                                    "argument_signature": arg_sig or "()",
                                    "data_type": ret_type or "STRING",
                                    "language": lang or "SQL",
                                    "body": fn_def or "",
                                },
                            }
                        )
                except Exception:  # noqa: BLE001
                    pass

                try:
                    cur.execute(list_procedures_sql(database, sch))
                    for sch_name, proc_name, arg_sig, ret_type, lang, proc_def in cur.fetchall():
                        extra_objects.append(
                            {
                                "object_type": "procedure",
                                "fqn": f"{database}.{sch_name}.{proc_name}",
                                "raw": {
                                    "argument_signature": arg_sig or "()",
                                    "data_type": ret_type or "",
                                    "language": lang or "SQL",
                                    "body": proc_def or "",
                                },
                            }
                        )
                except Exception:  # noqa: BLE001
                    pass

                for plural, obj_type in show_targets:
                    try:
                        cur.execute(show_objects_sql(plural, database, sch))
                        cols = [d[0].lower() for d in (cur.description or [])]
                        for row in cur.fetchall():
                            rec = dict(zip(cols, row))
                            if str(rec.get("is_builtin", "")).upper() == "Y":
                                continue
                            name = rec.get("name") or rec.get("argument_signature") or "unknown"
                            if str(name).upper().startswith("SYSTEM$"):
                                continue
                            sch_name = rec.get("schema_name") or sch or "PUBLIC"
                            extra_objects.append(
                                {
                                    "object_type": obj_type,
                                    "fqn": f"{database}.{sch_name}.{name}",
                                    "raw": {k: str(v) if v is not None else None for k, v in rec.items()},
                                }
                            )
                    except Exception:  # noqa: BLE001 - degraded privileges should not abort discovery
                        continue

            pk_by_table: dict[str, list[str]] = {}
            fk_by_table: dict[str, list[dict[str, str]]] = {}
            for sch in target_schemas:
                if not database or not sch:
                    continue
                try:
                    cur.execute(f"SHOW PRIMARY KEYS IN SCHEMA {database}.{sch}")
                    cols = [d[0].lower() for d in (cur.description or [])]
                    for row in cur.fetchall():
                        rec = dict(zip(cols, row))
                        tbl_fqn = f"{database}.{rec.get('schema_name', sch)}.{rec.get('table_name', '')}".upper()
                        col_name = str(rec.get("column_name", ""))
                        if col_name:
                            pk_by_table.setdefault(tbl_fqn, []).append(col_name)
                        extra_objects.append(
                            {
                                "object_type": "primary_key",
                                "fqn": f"{tbl_fqn}.{rec.get('constraint_name') or col_name}",
                                "raw": {"table_fqn": tbl_fqn, "column": col_name, "constraint_name": rec.get("constraint_name", "")},
                            }
                        )
                except Exception:  # noqa: BLE001
                    pass

                try:
                    cur.execute(f"SHOW IMPORTED KEYS IN SCHEMA {database}.{sch}")
                    cols = [d[0].lower() for d in (cur.description or [])]
                    for row in cur.fetchall():
                        rec = dict(zip(cols, row))
                        fk_tbl = f"{rec.get('fk_database_name', database)}.{rec.get('fk_schema_name', sch)}.{rec.get('fk_table_name', '')}".upper()
                        pk_tbl = f"{rec.get('pk_database_name', database)}.{rec.get('pk_schema_name', sch)}.{rec.get('pk_table_name', '')}".upper()
                        fk_col = str(rec.get("fk_column_name", ""))
                        pk_col = str(rec.get("pk_column_name", ""))
                        fk_name = str(rec.get("fk_name", fk_col))
                        fk_by_table.setdefault(fk_tbl, []).append(
                            {"column": fk_col, "ref_table": pk_tbl, "ref_column": pk_col, "constraint_name": fk_name}
                        )
                        extra_objects.append(
                            {
                                "object_type": "foreign_key",
                                "fqn": f"{fk_tbl}.{fk_name}",
                                "raw": {
                                    "table_fqn": fk_tbl,
                                    "column": fk_col,
                                    "ref_table": pk_tbl,
                                    "ref_column": pk_col,
                                    "constraint_name": fk_name,
                                },
                            }
                        )
                except Exception:  # noqa: BLE001
                    pass

        tables_payload = []
        for t in result.tables:
            t_key = t.fqn.upper()
            pks = set(pk_by_table.get(t_key, []))
            fks = fk_by_table.get(t_key, [])
            fk_cols = {f["column"] for f in fks}
            tables_payload.append(
                {
                    "fqn": t.fqn,
                    "row_count": t.row_count,
                    "size_bytes": t.size_bytes,
                    "primary_keys": list(pks),
                    "foreign_keys": fks,
                    "columns": [
                        {
                            "name": c.name,
                            "data_type": c.data_type,
                            "nullable": c.nullable,
                            "precision": c.precision,
                            "scale": c.scale,
                            "is_primary_key": c.name in pks,
                            "is_foreign_key": c.name in fk_cols,
                        }
                        for c in t.columns
                    ],
                }
            )

        return {
            "databases": result.databases,
            "schemas": result.schemas,
            "tables": tables_payload,
            "views": [{"fqn": v.fqn, "definition_sql": v.definition_sql} for v in result.views],
            "code_objects": extra_objects,
        }

    def extract_data(
        self,
        table: TableMetadata,
        partition: PartitionSpec,
        staging_prefix: str,
        storage: StorageAdapter,
    ) -> ExtractResult:
        conn = self._require_conn()
        safe_table = table.fqn.replace(".", "/")
        rel_dir = f"{staging_prefix.rstrip('/')}/{safe_table}/part-{partition.partition_index:04d}"

        # GB-scale path: Snowflake native COPY INTO ADLS external stage (zero Python RAM)
        if hasattr(storage, "get_snowflake_sas_url"):
            sas_info = storage.get_snowflake_sas_url(rel_dir)
            if sas_info:
                azure_url, sas_token = sas_info
                sql_select = build_partition_query(table, partition)
                if table.columns and any(
                    any(t in (c.data_type or "").upper() for t in ("TIMESTAMP", "VECTOR", "GEOGRAPHY", "GEOMETRY"))
                    for c in table.columns
                ):
                    proj = []
                    for c in table.columns:
                        col_id = f'"{c.name.replace(chr(34), chr(34) * 2)}"'
                        dt = (c.data_type or "").upper()
                        if "TIMESTAMP" in dt:
                            proj.append(f"TO_TIMESTAMP_NTZ({col_id}) AS {col_id}")
                        elif any(t in dt for t in ("VECTOR", "GEOGRAPHY", "GEOMETRY")):
                            proj.append(f"TO_VARCHAR({col_id}) AS {col_id}")
                        else:
                            proj.append(col_id)
                    sql_select = f"SELECT {', '.join(proj)} FROM ({sql_select}) _dep_unload"
                unload_sql = (
                    f"COPY INTO '{azure_url}/' FROM ({sql_select}) "
                    f"CREDENTIALS = (AZURE_SAS_TOKEN = '{sas_token}') "
                    f"FILE_FORMAT = (TYPE = PARQUET COMPRESSION = SNAPPY) "
                    f"HEADER = TRUE OVERWRITE = TRUE"
                )
                with conn.cursor() as cur:
                    cur.execute(unload_sql)
                    rows = cur.fetchall()
                row_count = int(rows[0][0]) if (rows and rows[0] and rows[0][0] is not None) else 0
                abfss_dir = (
                    f"abfss://{storage.container}@{storage.account_name}.dfs.core.windows.net/"
                    f"{rel_dir.lstrip('/')}"
                )
                return ExtractResult(
                    table_fqn=table.fqn,
                    partition_index=partition.partition_index,
                    staging_uri=abfss_dir,
                    row_count=row_count,
                    checksum=None,
                )

        # Fallback path when no ADLS account key / SAS token is configured
        sql = build_partition_query(table, partition)
        with conn.cursor() as cur:
            cur.execute(sql)
            arrow_table = cur.fetch_arrow_all()
        return write_arrow_table_to_parquet(
            arrow_table=arrow_table,
            table_fqn=table.fqn,
            partition_index=partition.partition_index,
            staging_prefix=staging_prefix,
            storage=storage,
        )

    def get_changes(self, table_fqn: str, watermark: str | None) -> list[dict[str, Any]]:
        conn = self._require_conn()
        sql = f"SELECT * FROM {table_fqn}"
        if watermark:
            sql += f" WHERE updated_at > '{watermark}'"
        with conn.cursor() as cur:
            cur.execute(sql)
            cols = [desc[0] for desc in cur.description]
            return [dict(zip(cols, row)) for row in cur.fetchall()]

    def compute_validation_metrics(
        self, table_fqn: str, checks: list[str], columns: list[dict[str, Any]] | None = None
    ) -> dict[str, Any]:
        conn = self._require_conn()
        metrics: dict[str, Any] = {"table_fqn": table_fqn}
        col_names = [c["name"] for c in (columns or [])][:5]
        with conn.cursor() as cur:
            if "row_count" in checks:
                cur.execute(f"SELECT COUNT(*) FROM {table_fqn}")
                metrics["row_count"] = int(cur.fetchone()[0])
            if "null_count" in checks and col_names:
                null_exprs = ", ".join(
                    f"SUM(CASE WHEN {c} IS NULL THEN 1 ELSE 0 END)" for c in col_names
                )
                cur.execute(f"SELECT {null_exprs} FROM {table_fqn}")
                row = cur.fetchone() or ()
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
                    agg_exprs = ", ".join(f"SUM({c}), MIN({c}), MAX({c})" for c in num_cols)
                    cur.execute(f"SELECT {agg_exprs} FROM {table_fqn}")
                    row = cur.fetchone() or ()
                    aggs: dict[str, dict[str, str]] = {}
                    for idx, c in enumerate(num_cols):
                        base = idx * 3
                        aggs[c.lower()] = {
                            "sum": str(row[base]) if row[base] is not None else "0",
                            "min": str(row[base + 1]) if row[base + 1] is not None else "None",
                            "max": str(row[base + 2]) if row[base + 2] is not None else "None",
                        }
                    metrics["aggregates"] = aggs
        return metrics
