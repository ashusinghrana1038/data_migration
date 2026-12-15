"""Standalone containerized Python worker for parallel partition extraction."""

from __future__ import annotations

import logging
from typing import Any

from backend.app.adapters.base import get_cloud_adapters
from backend.app.connectors.base import PartitionSpec, TableMetadata
from backend.app.connectors.registry import get_connector_registry

log = logging.getLogger(__name__)


def run_partition_worker(
    source_type: str,
    source_config: dict[str, Any],
    cloud_target: str,
    table_meta: TableMetadata,
    partition: PartitionSpec,
    staging_prefix: str,
) -> dict[str, Any]:
    """Extract a single partition via SourceConnector and write Parquet to StorageAdapter."""
    adapters = get_cloud_adapters(cloud_target)
    connector = get_connector_registry().get_source(source_type)
    try:
        connector.connect(source_config, adapters.secrets)
        result = connector.extract_data(table_meta, partition, staging_prefix, adapters.storage)
        log.info(
            "Partition %s[%d] staged to %s (%d rows)",
            result.table_fqn,
            result.partition_index,
            result.staging_uri,
            result.row_count,
        )
        return {
            "table_fqn": result.table_fqn,
            "partition_index": result.partition_index,
            "staging_uri": result.staging_uri,
            "row_count": result.row_count,
            "checksum": result.checksum,
        }
    finally:
        connector.close()
