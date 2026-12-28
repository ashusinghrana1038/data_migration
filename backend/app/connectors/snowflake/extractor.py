"""Snowflake partition extraction and Parquet staging helpers."""

from __future__ import annotations

import hashlib
import io
from typing import Any

from backend.app.adapters.base import StorageAdapter
from backend.app.connectors.base import ExtractResult, PartitionSpec, TableMetadata


def build_partition_query(table: TableMetadata, partition: PartitionSpec) -> str:
    """Build deterministic SQL query for a single partition."""
    base = f"SELECT * FROM {table.fqn}"
    if partition.key_column and partition.range_start is not None and partition.range_end is not None:
        return (
            f"{base} WHERE {partition.key_column} >= '{partition.range_start}' "
            f"AND {partition.key_column} < '{partition.range_end}'"
        )
    return base


SNOWFLAKE_PARQUET_COMPRESSIONS = {"AUTO", "LZO", "SNAPPY", "NONE"}


def resolve_parquet_compression(requested: str = "SNAPPY") -> str:
    """Return a Snowflake-supported Parquet compression codec, falling back to SNAPPY."""
    codec = (requested or "SNAPPY").strip().upper()
    return codec if codec in SNOWFLAKE_PARQUET_COMPRESSIONS else "SNAPPY"


def build_copy_into_unload_sql(
    table_fqn: str,
    stage_location: str,
    file_format: str | None = None,
    compression: str = "SNAPPY",
) -> str:
    """Build native Snowflake COPY INTO <stage> statement for large-table unload."""
    if file_format is None:
        resolved = resolve_parquet_compression(compression)
        file_format = f"TYPE = PARQUET COMPRESSION = {resolved}"
    return (
        f"COPY INTO '{stage_location}' FROM {table_fqn} "
        f"FILE_FORMAT = ({file_format}) HEADER = TRUE OVERWRITE = TRUE"
    )


def write_arrow_table_to_parquet(
    arrow_table: Any,
    table_fqn: str,
    partition_index: int,
    staging_prefix: str,
    storage: StorageAdapter,
    compression: str = "zstd",
) -> ExtractResult:
    """Serialize a PyArrow table to Parquet and upload via StorageAdapter."""
    import pyarrow.parquet as pq

    buf = io.BytesIO()
    pq.write_table(
        arrow_table,
        buf,
        compression=compression,
        coerce_timestamps="us",
        allow_truncated_timestamps=True,
    )
    payload = buf.getvalue()
    checksum = hashlib.sha256(payload).hexdigest()

    safe_table = table_fqn.replace(".", "/")
    uri = f"{staging_prefix.rstrip('/')}/{safe_table}/partition-{partition_index:04d}.parquet"
    final_uri = storage.write_bytes(uri, payload)
    return ExtractResult(
        table_fqn=table_fqn,
        partition_index=partition_index,
        staging_uri=final_uri,
        row_count=arrow_table.num_rows,
        checksum=checksum,
    )
