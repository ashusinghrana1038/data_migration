"""Pathway-agnostic PySpark distributed job for Step 7 (transform/mask/stage) & Step 8 (load)."""

from __future__ import annotations

import argparse
import json
import logging
from pathlib import Path
from typing import Any

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logging.getLogger("py4j").setLevel(logging.WARNING)
logging.getLogger("py4j.java_gateway").setLevel(logging.WARNING)
log = logging.getLogger("dep_migrator_spark")


def apply_column_transforms(df: Any, column_mappings: list[dict[str, Any]]) -> Any:
    """Normalize column casing and apply target type casts in PySpark."""
    from pyspark.sql import functions as F

    df = df.toDF(*[c.lower() for c in df.columns])

    for col_spec in column_mappings:
        col_name = col_spec["name"].lower()
        target_type = col_spec.get("target_type")
        if col_name in df.columns and target_type:
            df = df.withColumn(col_name, F.col(col_name).cast(target_type))
    return df


def apply_quality_rules(df: Any, dq_rules: list[dict[str, Any]]) -> tuple[Any, Any]:
    """Split DataFrame into (good_df, bad_df) based on active DataQualityRules."""
    if not dq_rules:
        return df, None
    from pyspark.sql import functions as F

    good_cond = F.lit(True)
    helper_cols: list[str] = []
    for idx, r in enumerate(dq_rules):
        if r.get("action", "QUARANTINE").upper() not in {"QUARANTINE", "ERROR"}:
            continue
        col_name = str(r.get("column_name", "")).lower()
        if col_name not in df.columns:
            continue
        rtype = r.get("rule_type", "").upper()
        params = r.get("params") or {}
        c = F.col(col_name)
        if rtype == "NOT_NULL":
            good_cond = good_cond & c.isNotNull()
        elif rtype == "REGEX" and params.get("pattern"):
            good_cond = good_cond & (c.isNull() | c.cast("string").rlike(str(params["pattern"])))
        elif rtype == "RANGE":
            if params.get("min") is not None:
                good_cond = good_cond & (c.isNull() | (c >= params["min"]))
            if params.get("max") is not None:
                good_cond = good_cond & (c.isNull() | (c <= params["max"]))
        elif rtype in {"ALLOWED_VALUES", "ACCEPTED_VALUES"} and isinstance(params.get("values"), list):
            good_cond = good_cond & (c.isNull() | c.isin(params["values"]))
        elif rtype == "MAX_LENGTH" and params.get("max_length") is not None:
            good_cond = good_cond & (c.isNull() | (F.length(c.cast("string")) <= int(params["max_length"])))
        elif rtype == "UNIQUE":
            from pyspark.sql.window import Window

            helper_col = f"__dq_uniq_{idx}"
            df = df.withColumn(helper_col, F.count("*").over(Window.partitionBy(col_name)))
            helper_cols.append(helper_col)
            good_cond = good_cond & (c.isNull() | (F.col(helper_col) == 1))

    good_df = df.filter(good_cond)
    bad_df = df.filter(~good_cond)
    if helper_cols:
        good_df = good_df.drop(*helper_cols)
        bad_df = bad_df.drop(*helper_cols)
    return good_df, bad_df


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
) -> dict[str, Any]:
    """Read staged Parquet files, apply DQ/quarantine, write staging/Delta, and log progress."""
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
        aligned = transformed.select(
            *[
                (F.col(f.name) if f.name in transformed.columns else F.lit(None))
                .cast(f.dataType)
                .alias(f.name)
                for f in target_schema
            ]
        )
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

    results = []
    for item in manifest.get("items", []):
        write_delta = destination_type == "databricks"
        res = run_transform_and_stage(
            spark=spark,
            input_uris=item["staging_uris"],
            target_table_fqn=item["target_fqn"],
            column_mappings=item.get("column_mappings", []),
            staging_uri=item.get("transformed_staging_uri"),
            write_delta=write_delta,
            overwrite=bool(item.get("overwrite", False)),
            dq_rules=item.get("dq_rules", []),
            quarantine_uri=item.get("quarantine_uri"),
        )
        results.append(res)

    metadata_results = []
    for meta in manifest.get("deferred_metadata", []):
        stmts = meta.get("statements") or []
        target_fqn = meta.get("target_fqn") or meta.get("source_fqn")
        obj_type = meta.get("object_type", "object")
        try:
            for stmt in stmts:
                if stmt and stmt.strip():
                    spark.sql(stmt)
            log.info("Applied %s metadata: %s", obj_type, target_fqn)
            metadata_results.append(
                {
                    "object_type": obj_type,
                    "source_fqn": meta.get("source_fqn"),
                    "target_fqn": target_fqn,
                    "status": "SUCCEEDED",
                }
            )
        except Exception as exc:
            log.error("Failed metadata %s (%s): %s", target_fqn, obj_type, exc)
            metadata_results.append(
                {
                    "object_type": obj_type,
                    "source_fqn": meta.get("source_fqn"),
                    "target_fqn": target_fqn,
                    "status": "FAILED",
                    "error": str(exc),
                }
            )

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
