"""Tests for compatibility mapping, SQLGlot translation, and topological DAG sorting."""

from __future__ import annotations

import json

from backend.app.db.models import CanonicalObject
from backend.app.engine.mapping.compatibility_engine import (
    _apply_code_object_target_namespace,
    _tables_in_foreign_key_order,
    _target_schema_name,
)
from backend.app.engine.mapping.automapper.context_builder import build_table_mapping_context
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


def test_explicit_target_schema_prefixes_source_schema_namespace() -> None:
    target_schema = _target_schema_name(
        "TEST_DATABASE",
        "APP",
        "TEST_DATABASE",
        use_direct_schema=False,
        is_snowflake_target=False,
        configured_target_schema="App",
    )

    assert target_schema == "app__app"


def test_explicit_target_schema_prefixes_source_schema() -> None:
    target_schema = _target_schema_name(
        "TEST_DATABASE",
        "APP",
        "TEST_DATABASE",
        use_direct_schema=False,
        is_snowflake_target=False,
        configured_target_schema="test_db",
    )

    assert target_schema == "test_db__app"


def test_code_object_target_uses_configured_target_schema_namespace() -> None:
    converted = {
        "object_type": "function",
        "target_fqn": "dep_dev_databricks.test_database__app.fn_clean_email",
        "statements": [
            "CREATE OR REPLACE FUNCTION dep_dev_databricks.test_database__app.fn_clean_email()"
        ],
        "artifacts": {
            "dep_dev_databricks_test_database__app_fn_clean_email.py": "old namespace"
        },
    }

    result = _apply_code_object_target_namespace(
        converted, "dep_dev_databricks", "test_db__app"
    )

    assert result["target_fqn"] == "dep_dev_databricks.test_db__app.fn_clean_email"
    assert "dep_dev_databricks.test_db__app.fn_clean_email" in result["statements"][0]
    assert "dep_dev_databricks_test_db__app_fn_clean_email.py" in result["artifacts"]


def test_fk_parent_table_is_mapped_before_child() -> None:
    child = {
        "fqn": "DB.APP.ORDERS",
        "foreign_keys": [{"ref_table": "DB.APP.CUSTOMERS", "column": "CUSTOMER_ID"}],
    }
    parent = {"fqn": "DB.APP.CUSTOMERS", "foreign_keys": []}

    ordered = _tables_in_foreign_key_order([child, parent])

    assert [table["fqn"] for table in ordered] == ["DB.APP.CUSTOMERS", "DB.APP.ORDERS"]


def test_automapper_context_includes_referenced_target_type_for_fk_child() -> None:
    context = build_table_mapping_context(
        source_system="snowflake",
        destination_system="databricks",
        source_fqn="DB.APP.ORDERS",
        target_fqn="catalog.test_db__app.orders",
        columns=[{"name": "CUSTOMER_ID", "data_type": "NUMBER", "precision": 38, "scale": 0}],
        related_column_mappings=[
            {
                "child_column": "CUSTOMER_ID",
                "referenced_source_fqn": "DB.APP.CUSTOMERS",
                "referenced_column": "CUSTOMER_ID",
                "required_target_type": "DECIMAL(38,0)",
            }
        ],
    )

    assert context["foreign_key_type_constraints"][0]["required_target_type"] == "DECIMAL(38,0)"


def test_target_schema_defaults_to_source_database_and_schema() -> None:
    target_schema = _target_schema_name(
        "TEST_DATABASE",
        "APP",
        "TEST_DATABASE",
        use_direct_schema=False,
        is_snowflake_target=False,
        configured_target_schema=None,
    )

    assert target_schema == "test_database__app"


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
