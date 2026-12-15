"""Snowflake Streams / Watermark CDC Provider -> Databricks Delta MERGE INTO."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from backend.app.engine.cdc.base import CdcBatchResult, CdcProvider


class SnowflakeCdcProvider(CdcProvider):
    """Reads incremental deltas from Snowflake (watermark column) and merges into Databricks."""

    provider_type = "watermark"

    def _pick_watermark_column(self, table_obj: Any) -> str | None:
        cols = (table_obj.target_schema or {}).get("columns", [])
        preferred = ("UPDATED_AT", "MODIFIED_AT", "LAST_UPDATED", "CREATED_AT", "SIGNUP_DATE")
        col_names = {str(c.get("name", "")).upper(): c.get("name") for c in cols}
        for p in preferred:
            if p in col_names:
                return str(col_names[p])
        for c in cols:
            dt = str(c.get("source_type") or c.get("data_type") or "").upper()
            if "TIMESTAMP" in dt or "DATE" in dt:
                return str(c.get("name"))
        return None

    def _pick_pk_columns(self, table_obj: Any) -> list[str]:
        cols = (table_obj.target_schema or {}).get("columns", [])
        pks = [str(c.get("target_name") or c.get("name", "")).lower() for c in cols if c.get("is_primary_key")]
        if pks:
            return pks
        if cols:
            return [str(cols[0].get("target_name") or cols[0].get("name", "")).lower()]
        return []

    def sync_table(
        self,
        *,
        migration: Any,
        table_obj: Any,
        checkpoint: Any,
        adapters: Any,
        src_connector: Any,
        dst_connector: Any,
    ) -> CdcBatchResult:
        wm_col = (checkpoint.watermark_column if checkpoint else None) or self._pick_watermark_column(table_obj)
        last_wm = checkpoint.last_offset_or_watermark if checkpoint else None
        pk_cols = self._pick_pk_columns(table_obj)

        # Query incremental rows from Snowflake
        src_fqn = table_obj.source_fqn
        tgt_fqn = table_obj.target_fqn
        where_clause = f" WHERE {wm_col} > '{last_wm}'" if (wm_col and last_wm) else ""
        sql = f"SELECT * FROM {src_fqn}{where_clause}"

        rows_fetched = 0
        new_wm = last_wm
        staging_uri = None
        delta_rows: list[dict[str, Any]] = []

        conn = getattr(src_connector, "_conn", None)
        if conn is not None:
            with conn.cursor() as cur:
                cur.execute(sql)
                arrow_table = cur.fetch_arrow_all()
                rows_fetched = arrow_table.num_rows if arrow_table is not None else 0
                if rows_fetched > 0:
                    delta_rows = arrow_table.to_pylist()
                if rows_fetched > 0 and wm_col:
                    col_idx = [c.upper() for c in arrow_table.column_names].index(wm_col.upper())
                    vals = [v for v in arrow_table.column(col_idx).to_pylist() if v is not None]
                    if vals:
                        new_wm = str(max(vals))
                if rows_fetched > 0:
                    from backend.app.connectors.snowflake.extractor import write_arrow_table_to_parquet

                    res = write_arrow_table_to_parquet(
                        arrow_table=arrow_table,
                        table_fqn=src_fqn,
                        partition_index=9999,
                        staging_prefix=f"migration-data/{migration.id}/cdc",
                        storage=adapters.storage,
                    )
                    staging_uri = res.staging_uri

        if rows_fetched > 0 and hasattr(dst_connector, "merge_changes"):
            dst_connector.merge_changes(tgt_fqn, staging_uri or "", pk_cols, rows=delta_rows)

        if not new_wm and wm_col:
            new_wm = datetime.now(timezone.utc).isoformat()

        return CdcBatchResult(
            table_fqn=src_fqn,
            target_fqn=tgt_fqn,
            provider_type=self.provider_type,
            watermark_column=wm_col,
            new_watermark=new_wm,
            rows_fetched=rows_fetched,
            rows_upserted=rows_fetched,
            rows_deleted=0,
            staging_uri=staging_uri,
        )
