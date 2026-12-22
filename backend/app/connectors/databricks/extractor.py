"""Databricks Delta Lake -> Arrow -> Parquet staging helpers."""

from __future__ import annotations

import hashlib
import io
from typing import Any

from backend.app.connectors.base import PartitionSpec, TableMetadata


def build_partition_query(table: TableMetadata, partition: PartitionSpec) -> str:
    """Build deterministic SQL query for extracting a Databricks Delta table partition."""
    fqn = table.fqn
    if partition.key_column and partition.range_start is not None and partition.range_end is not None:
        return (
            f"SELECT * FROM {fqn} "
            f"WHERE `{partition.key_column}` >= '{partition.range_start}' "
            f"AND `{partition.key_column}` < '{partition.range_end}'"
        )
    if partition.range_start is not None and partition.range_end is not None:
        offset = int(partition.range_start)
        limit = max(int(partition.range_end) - offset, 0)
        order_col = f"`{table.columns[0].name}`" if table.columns else "1"
        return f"SELECT * FROM {fqn} ORDER BY {order_col} LIMIT {limit} OFFSET {offset}"
    return f"SELECT * FROM {fqn}"


def rows_to_parquet_bytes(columns: list[str], rows: list[list[Any]]) -> tuple[bytes, str]:
    """Serialize Databricks statement result rows into ZSTD-compressed Parquet bytes."""
    import pyarrow as pa
    import pyarrow.parquet as pq

    col_data: dict[str, list[Any]] = {c: [] for c in columns}
    for row in rows:
        for idx, col in enumerate(columns):
            col_data[col].append(row[idx] if idx < len(row) else None)
    table = pa.table(col_data)
    buf = io.BytesIO()
    pq.write_table(table, buf, compression="zstd")
    raw = buf.getvalue()
    checksum = hashlib.sha256(raw).hexdigest()
    return raw, checksum
