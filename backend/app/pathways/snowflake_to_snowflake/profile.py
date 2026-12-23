"""Snowflake -> Snowflake PathwayProfile."""

from __future__ import annotations

from typing import Any

from backend.app.pathways.base import ExecutionStrategy, PathwayProfile
from backend.app.pathways.snowflake_to_snowflake.dialect import translate_snowflake_to_snowflake
from backend.app.pathways.snowflake_to_snowflake.object_converters import (
    convert_snowflake_same_platform_object,
)


class SnowflakeToSnowflakeProfile(PathwayProfile):
    source_type = "snowflake"
    destination_type = "snowflake"
    source_dialect = "snowflake"
    target_dialect = "snowflake"
    mapping_filename = "snowflake_to_snowflake.yaml"

    def choose_execution_strategy(
        self, row_count: int, size_bytes: int, defaults: dict[str, Any]
    ) -> ExecutionStrategy:
        engine_cfg = defaults.get("engine", {})
        small_threshold = int(engine_cfg.get("small_table_threshold_rows", 500_000))
        partition_rows = int(engine_cfg.get("default_partition_rows", 25_000_000))

        if row_count <= small_threshold:
            return ExecutionStrategy(
                mode="direct_extract",
                partition_rows=max(row_count, 1),
                use_spark=False,
                bulk_loader="PUT + COPY INTO",
            )
        return ExecutionStrategy(
            mode="partitioned_parquet_staging",
            partition_rows=partition_rows,
            use_spark=True,
            bulk_loader="PUT + COPY INTO",
        )

    def translate_sql(self, sql: str) -> tuple[str, list[str]]:
        return translate_snowflake_to_snowflake(sql)

    def convert_code_object(
        self,
        obj: dict[str, Any],
        target_catalog: str,
        table_fqn_map: dict[str, str],
    ) -> dict[str, Any]:
        return convert_snowflake_same_platform_object(obj, target_catalog, table_fqn_map)
