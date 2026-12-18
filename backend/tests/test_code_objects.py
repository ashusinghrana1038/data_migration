"""Tests for pathway code object conversion (UDFs, procedures, streams, tasks, sequences)."""

from __future__ import annotations

from backend.app.db.models import Migration
from backend.app.pathways.registry import get_pathway_registry


def test_pathway_convert_code_objects_handles_all_types() -> None:
    mig = Migration(
        id="mig-obj-1",
        name="Obj Test",
        source_type="snowflake",
        destination_type="databricks",
        destination_config={"catalog": "dep_dev"},
    )
    pathway = get_pathway_registry().get("snowflake", "databricks")
    raw_objects = [
        {"object_type": "function", "fqn": "DB.APP.ADD_ONE", "raw": {"language": "SQL", "body": "SELECT 1"}},
        {"object_type": "procedure", "fqn": "DB.APP.JS_PROC", "raw": {"language": "JAVASCRIPT", "body": "return 1;"}},
        {"object_type": "stream", "fqn": "DB.APP.ORD_STREAM", "raw": {"table_name": "DB.APP.ORDERS"}},
        {"object_type": "task", "fqn": "DB.APP.NIGHTLY_TASK", "raw": {"definition": "CALL DB.APP.JS_PROC()"}},
        {"object_type": "sequence", "fqn": "DB.APP.ORD_SEQ", "raw": {}},
        {"object_type": "file_format", "fqn": "DB.APP.PARQUET_FF", "raw": {}},
    ]
    tbl_map = {"DB.APP.ORDERS": "dep_dev.db__app.orders"}

    converted = [pathway.convert_code_object(obj, mig, tbl_map) for obj in raw_objects]
    by_type = {c["object_type"]: c for c in converted}

    assert by_type["function"]["status"] == "Converted"
    assert by_type["function"]["auto_apply"] is True
    assert by_type["procedure"]["kind"] == "NOTEBOOK"
    assert by_type["procedure"]["status"] == "Unsupported"
    assert by_type["stream"]["status"] == "Converted"
    assert "delta.enableChangeDataFeed" in by_type["stream"]["statements"][0]
    assert by_type["task"]["kind"] == "JOB"
    assert by_type["task"]["status"] == "Unsupported"
    assert by_type["sequence"]["status"] == "Unsupported"
    assert by_type["file_format"]["status"] == "SKIPPED"
