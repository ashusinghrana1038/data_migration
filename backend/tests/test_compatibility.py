"""Tests for compatibility mapping, SQLGlot translation, and topological DAG sorting."""

from __future__ import annotations

import json

from backend.app.db.models import CanonicalObject
from backend.app.engine.mapping.automapper.response_parser import parse_agent_table_response
from backend.app.engine.mapping.dependency_graph import build_dependency_graph, topological_sort_objects
from backend.app.pathways.registry import get_pathway_registry


def test_automapper_response_parser_handles_mapped_and_unsupported() -> None:
    src_cols = [
        {"name": "AMOUNT", "data_type": "NUMBER(18,2)", "nullable": False},
        {"name": "EMBEDDING", "data_type": "VECTOR", "nullable": True},
    ]
    agent_json = json.dumps(
        {
            "table_reasoning": "Standard mapping with unsupported VECTOR column.",
            "columns": [
                {
                    "source_column": "AMOUNT",
                    "target_column": "amount",
                    "target_type": "DECIMAL(18,2)",
                    "canonical_type": "DECIMAL",
                    "compatibility_status": "Converted",
                    "confidence": 0.98,
                    "reasoning": "Precision and scale preserved as DECIMAL(18,2).",
                    "unmapped_reason": None,
                    "pii_detected": False,
                    "suggested_masking": None,
                },
                {
                    "source_column": "EMBEDDING",
                    "target_column": "embedding",
                    "target_type": None,
                    "canonical_type": "VECTOR",
                    "compatibility_status": "Unsupported",
                    "confidence": 0.0,
                    "reasoning": "No native Databricks Delta equivalent for VECTOR.",
                    "unmapped_reason": "No native Databricks Delta equivalent for VECTOR.",
                    "pii_detected": False,
                    "suggested_masking": None,
                },
            ],
        }
    )
    cols, tbl_reason = parse_agent_table_response(agent_json, src_cols)
    assert "unsupported" in (tbl_reason or "").lower()
    assert cols[0]["target_type"] == "DECIMAL(18,2)"
    assert cols[0]["compatibility_status"] == "Converted"
    assert cols[0]["confidence"] == 0.98
    assert cols[1]["target_type"] is None
    assert cols[1]["compatibility_status"] == "Unsupported"
    assert cols[1]["confidence"] == 0.0
    assert cols[1]["unmapped_reason"]


def test_sqlglot_view_translation() -> None:
    pathway = get_pathway_registry().get("snowflake", "databricks")
    sql, warnings = pathway.translate_sql("SELECT NVL(a, 0), CURRENT_TIMESTAMP() FROM db.sch.tbl")
    assert "COALESCE" in sql.upper() or "NVL" in sql.upper()
    assert isinstance(warnings, list)


def test_topological_sort_orders_schema_table_view() -> None:
    view = CanonicalObject(
        object_type="view",
        source_fqn="DB.SCH.V1",
        target_fqn="cat.sch.v1",
        dependencies=["DB.SCH", "DB.SCH.T1"],
    )
    table = CanonicalObject(
        object_type="table",
        source_fqn="DB.SCH.T1",
        target_fqn="cat.sch.t1",
        dependencies=["DB.SCH"],
    )
    schema = CanonicalObject(
        object_type="schema",
        source_fqn="DB.SCH",
        target_fqn="cat.sch",
        dependencies=[],
    )
    ordered = topological_sort_objects([view, table, schema])
    assert [o.object_type for o in ordered] == ["schema", "table", "view"]


def test_build_dependency_graph_links_all_objects() -> None:
    schema = CanonicalObject(object_type="schema", source_fqn="DB.APP", target_fqn="cat.db__app", dependencies=[])
    table = CanonicalObject(
        object_type="table", source_fqn="DB.APP.ORDERS", target_fqn="cat.db__app.orders", dependencies=["DB.APP"]
    )
    view = CanonicalObject(
        object_type="view",
        source_fqn="DB.APP.V_ORDERS",
        target_fqn="cat.db__app.v_orders",
        translated_sql="SELECT * FROM cat.db__app.orders",
        dependencies=["DB.APP"],
    )
    proc = CanonicalObject(
        migration_id="m1",
        object_type="procedure",
        source_fqn="DB.APP.SP_COUNT",
        target_fqn="cat.db__app.sp_count",
        translated_sql="SELECT COUNT(*) FROM cat.db__app.orders",
        target_schema={"kind": "SQL", "source_sql": "SELECT COUNT(*) FROM DB.APP.ORDERS"},
        dependencies=["DB.APP"],
        compatibility_status="Converted",
    )
    graph = build_dependency_graph("m1", [schema, table, view, proc])
    assert graph["summary"]["total_nodes"] == 4
    edge_tuples = {(e["source"], e["target"], e["relationship"]) for e in graph["edges"]}
    assert ("DB.APP", "DB.APP.ORDERS", "CONTAINS") in edge_tuples
    assert ("DB.APP.ORDERS", "DB.APP.V_ORDERS", "REFERENCED_BY") in edge_tuples
    assert ("DB.APP.ORDERS", "DB.APP.SP_COUNT", "REFERENCED_BY") in edge_tuples
