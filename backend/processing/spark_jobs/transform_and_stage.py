"""Thin pathway-agnostic PySpark batch job entrypoint for Step 6 (transform/DQ/stage/load)."""

from __future__ import annotations

import argparse
import json
import logging
import sys
from pathlib import Path
from typing import Any

_SCRIPT_PATH = globals().get("__file__") or globals().get("filename")
_JOB_DIR = str(Path(_SCRIPT_PATH).resolve().parent) if _SCRIPT_PATH else str(Path.cwd())
if _JOB_DIR not in sys.path:
    sys.path.insert(0, _JOB_DIR)

from metadata import apply_deferred_metadata
from quality import apply_quality_rules
from transforms import apply_column_transforms, find_matching_column

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logging.getLogger("py4j").setLevel(logging.WARNING)
logging.getLogger("py4j.java_gateway").setLevel(logging.WARNING)
log = logging.getLogger("dep_migrator_spark")


def run_transform_and_stage(
    spark: Any,
    input_uris: list[str],
    target_table_fqn: str,
    column_mappings: list[dict[str, Any]],
    staging_uri: str | None = None,
    write_delta: bool = True,
    overwrite: bool = False,
    dq_rules: list[dict[str, Any]] | None = None,
    quarantine_uri: str | None = None,
    source_table_fqn: str | None = None,
) -> dict[str, Any]:
    """Read staged Parquet files (or Delta table directly), apply transforms/DQ, write staging/Delta."""
    if source_table_fqn:
        log.info("Reading Delta source table directly in Spark: %s -> %s", source_table_fqn, target_table_fqn)
        df = spark.table(source_table_fqn)
    else:
        log.info("Reading %d staged Parquet file(s) for %s: %s", len(input_uris), target_table_fqn, input_uris)
        df = spark.read.parquet(*input_uris)
    transformed = apply_column_transforms(df, column_mappings)
    rows_read = transformed.count()
    good_df, bad_df = apply_quality_rules(transformed, dq_rules or [])
    good_rows = good_df.count() if bad_df is not None else rows_read
    bad_rows = (rows_read - good_rows) if bad_df is not None else 0
    if bad_df is not None and bad_rows > 0 and quarantine_uri:
        bad_df.write.mode("overwrite").option("compression", "zstd").parquet(quarantine_uri)
        log.warning("Quarantined %d bad row(s) for %s to %s", bad_rows, target_table_fqn, quarantine_uri)
    transformed = good_df
    row_count = good_rows
    log.info("Transformed %d good row(s) (%d quarantined) for %s", row_count, bad_rows, target_table_fqn)

    if staging_uri:
        transformed.write.mode("overwrite").option("compression", "zstd").parquet(staging_uri)
        log.info("Wrote transformed Parquet to %s", staging_uri)

    if write_delta:
        from pyspark.sql import functions as F

        target_schema = spark.table(target_table_fqn).schema
        aligned_columns = []
        missing_required = []
        for field in target_schema:
            source_name = find_matching_column(field.name, transformed.columns)
            if source_name is None:
                if not field.nullable:
                    missing_required.append(field.name)
                aligned_columns.append(F.lit(None).cast(field.dataType).alias(field.name))
                continue

            quoted_source_name = f"`{source_name.replace('`', '``')}`"
            aligned_columns.append(
                F.col(quoted_source_name).cast(field.dataType).alias(field.name)
            )

        if missing_required:
            raise ValueError(
                f"Required target column(s) have no matching transformed source column for "
                f"{target_table_fqn}: {', '.join(missing_required)}. "
                f"Available columns: {', '.join(transformed.columns)}"
            )

        aligned = transformed.select(*aligned_columns)
        aligned.write.insertInto(target_table_fqn, overwrite=overwrite)
        log.info("Inserted %d row(s) into Delta table %s (overwrite=%s)", row_count, target_table_fqn, overwrite)

    return {
        "target_table_fqn": target_table_fqn,
        "rows_read": rows_read,
        "good_rows": good_rows,
        "bad_rows": bad_rows,
        "quarantine_uri": quarantine_uri if bad_rows > 0 else None,
        "row_count": row_count,
        "status": "SUCCEEDED",
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="DEP Migrator Pathway-Agnostic Spark Runner")
    parser.add_argument("--run_manifest", required=True, help="Path to run_manifest.json")
    parser.add_argument("--results_path", required=True, help="Output path for results.json")
    args, _ = parser.parse_known_args()

    from pyspark.sql import SparkSession

    spark = SparkSession.builder.appName("dep-migrator-spark").getOrCreate()
    spark.sparkContext.setLogLevel("WARN")
    manifest = json.loads(Path(args.run_manifest).read_text(encoding="utf-8"))
    destination_type = manifest.get("destination_type", "databricks").lower()
    log.info(
        "Starting Spark batch for migration=%s pathway=%s->%s items=%d",
        manifest.get("migration_id"),
        manifest.get("source_type"),
        destination_type,
        len(manifest.get("items", [])),
    )

    results = [
        run_transform_and_stage(
            spark=spark,
            input_uris=item["staging_uris"],
            target_table_fqn=item["target_fqn"],
            column_mappings=item.get("column_mappings", []),
            staging_uri=item.get("transformed_staging_uri"),
            write_delta=(destination_type == "databricks"),
            overwrite=bool(item.get("overwrite", False)),
            dq_rules=item.get("dq_rules", []),
            quarantine_uri=item.get("quarantine_uri"),
            source_table_fqn=item.get("source_table_fqn"),
        )
        for item in manifest.get("items", [])
    ]

    metadata_results = apply_deferred_metadata(spark, manifest.get("deferred_metadata", []))

    out_path = Path(args.results_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    summary = {
        "migration_id": manifest.get("migration_id"),
        "results": results,
        "metadata_results": metadata_results,
    }
    out_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    log.info("Spark batch completed. Results written to %s", args.results_path)


if __name__ == "__main__":
    main()
