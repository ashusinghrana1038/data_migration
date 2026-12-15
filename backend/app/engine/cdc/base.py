"""Abstract CDC Provider interface for pluggable Snowflake Streams/Watermark and future Kafka+Debezium."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any


@dataclass
class CdcBatchResult:
    table_fqn: str
    target_fqn: str
    provider_type: str
    watermark_column: str | None
    new_watermark: str | None
    rows_fetched: int
    rows_upserted: int
    rows_deleted: int
    staging_uri: str | None = None


class CdcProvider(ABC):
    """Pluggable CDC source provider interface."""

    provider_type: str = "base"

    @abstractmethod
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
        """Fetch incremental changes since checkpoint and apply to destination."""
