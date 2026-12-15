"""Standardized SourceConnector and DestinationConnector contracts."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any

from backend.app.adapters.base import SecretsAdapter, StorageAdapter


@dataclass(frozen=True)
class ConnectorCapabilities:
    system_name: str
    dialect: str
    supports_bulk_unload: bool = False
    supports_bulk_load: bool = False
    supports_partitioned_read: bool = True
    supports_cdc: bool = False
    supports_views: bool = True
    supports_constraints: bool = True
    supported_types: list[str] = field(default_factory=list)
    bulk_mechanism: str = "query"
    limits: dict[str, Any] = field(default_factory=dict)


@dataclass
class ColumnMetadata:
    name: str
    data_type: str
    nullable: bool = True
    default: str | None = None
    precision: int | None = None
    scale: int | None = None
    is_primary_key: bool = False
    comment: str | None = None


@dataclass
class TableMetadata:
    database: str
    schema: str
    name: str
    columns: list[ColumnMetadata] = field(default_factory=list)
    row_count: int = 0
    size_bytes: int = 0
    primary_keys: list[str] = field(default_factory=list)
    foreign_keys: list[dict[str, Any]] = field(default_factory=list)

    @property
    def fqn(self) -> str:
        return f"{self.database}.{self.schema}.{self.name}"


@dataclass
class ViewMetadata:
    database: str
    schema: str
    name: str
    definition_sql: str

    @property
    def fqn(self) -> str:
        return f"{self.database}.{self.schema}.{self.name}"


@dataclass
class DiscoveryResult:
    databases: list[str] = field(default_factory=list)
    schemas: list[str] = field(default_factory=list)
    tables: list[TableMetadata] = field(default_factory=list)
    views: list[ViewMetadata] = field(default_factory=list)


@dataclass(frozen=True)
class PartitionSpec:
    table_fqn: str
    partition_index: int
    key_column: str | None = None
    range_start: str | None = None
    range_end: str | None = None


@dataclass
class ExtractResult:
    table_fqn: str
    partition_index: int
    staging_uri: str
    row_count: int
    checksum: str | None = None


@dataclass
class LoadResult:
    table_fqn: str
    loaded_rows: int
    loaded_files: list[str] = field(default_factory=list)


class BaseConnector(ABC):
    """Shared lifecycle contract for both source and destination connectors."""

    system_name: str = ""

    @abstractmethod
    def connect(self, config: dict[str, Any], secrets: SecretsAdapter | None = None) -> None:
        """Establish and verify a live connection using managed credentials."""

    @abstractmethod
    def get_capabilities(self) -> ConnectorCapabilities:
        """Declare supported object types, data types, bulk mechanisms, and limits."""

    def close(self) -> None:
        """Release any open connection handles."""


class SourceConnector(BaseConnector):
    """Contract implemented by every source database/platform connector."""

    @abstractmethod
    def discover(self, scope: dict[str, Any]) -> DiscoveryResult:
        """Discover databases, schemas, tables, and views matching scope."""

    @abstractmethod
    def extract_metadata(self, scope: dict[str, Any]) -> dict[str, Any]:
        """Extract raw native metadata definitions, constraints, and dependencies."""

    @abstractmethod
    def extract_data(
        self,
        table: TableMetadata,
        partition: PartitionSpec,
        staging_prefix: str,
        storage: StorageAdapter,
    ) -> ExtractResult:
        """Extract a single partition to Parquet in object storage."""

    @abstractmethod
    def get_changes(self, table_fqn: str, watermark: str | None) -> list[dict[str, Any]]:
        """Read incremental changes since watermark."""

    @abstractmethod
    def compute_validation_metrics(self, table_fqn: str, checks: list[str]) -> dict[str, Any]:
        """Compute source-side row counts, null counts, and aggregates for Step 10."""


class DestinationConnector(BaseConnector):
    """Contract implemented by every target database/platform connector."""

    @abstractmethod
    def create_target_objects(self, objects: list[dict[str, Any]]) -> list[str]:
        """Create target databases/schemas and base tables in dependency order (Step 5)."""

    @abstractmethod
    def load_data(
        self,
        target_fqn: str,
        staging_uris: list[str],
        storage: StorageAdapter,
    ) -> LoadResult:
        """Idempotently bulk-load staged Parquet files into the target table (Step 8)."""

    @abstractmethod
    def apply_metadata(self, deferred_objects: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Apply deferred PKs, FKs, views, and permissions in dependency order (Step 9)."""

    @abstractmethod
    def compute_validation_metrics(self, table_fqn: str, checks: list[str]) -> dict[str, Any]:
        """Compute destination-side row counts, null counts, and aggregates for Step 10."""
