"""PathwayProfile contract combining mapping, execution strategy, and validation policy."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from backend.app.config import PROJECT_ROOT, load_yaml


@dataclass(frozen=True)
class ExecutionStrategy:
    mode: str  # direct_extract | partitioned_parquet_staging
    partition_rows: int
    use_spark: bool
    bulk_loader: str


@dataclass(frozen=True)
class ValidationPolicy:
    checks: list[str] = field(default_factory=lambda: ["schema", "row_count", "null_count", "aggregate"])
    row_count_tolerance_pct: float = 0.0


class PathwayProfile(ABC):
    """Contract for a (source_type -> destination_type) migration pathway."""

    source_type: str = ""
    destination_type: str = ""
    source_dialect: str = ""
    target_dialect: str = ""
    mapping_filename: str = ""

    @property
    def pathway_id(self) -> str:
        return f"{self.source_type}_to_{self.destination_type}"

    def load_type_mappings(self) -> dict[str, Any]:
        path: Path = (
            PROJECT_ROOT / "backend" / "app" / "engine" / "mapping" / "templates" / self.mapping_filename
        )
        return load_yaml(path).get("type_mappings", {})

    @abstractmethod
    def choose_execution_strategy(
        self, row_count: int, size_bytes: int, defaults: dict[str, Any]
    ) -> ExecutionStrategy:
        """Select optimal extraction/loading strategy for a table."""

    @abstractmethod
    def translate_sql(self, sql: str) -> tuple[str, list[str]]:
        """Translate source SQL (e.g. view definition) to target dialect; return (sql, warnings)."""

    def validation_policy(self) -> ValidationPolicy:
        return ValidationPolicy()

    def convert_code_object(
        self,
        obj: dict[str, Any],
        target_catalog: str,
        table_fqn_map: dict[str, str],
    ) -> dict[str, Any]:
        """Convert a non-table object (procedure, UDF, stream, task, policy, etc.) for target."""
        return {
            "object_type": obj.get("object_type", "unknown"),
            "source_fqn": obj.get("fqn", ""),
            "target_fqn": None,
            "kind": "NONE",
            "source_sql": None,
            "statements": [],
            "artifacts": {},
            "status": "Unsupported",
            "warnings": ["No automated object converter implemented for this pathway."],
            "auto_apply": False,
        }
