"""Topological dependency graph ordering for schemas, tables, and views."""

from __future__ import annotations

from collections import defaultdict, deque
import re
from typing import Any

from backend.app.core.exceptions import ConflictError
from backend.app.db.models import CanonicalObject

_TYPE_PRIORITY = {"schema": 0, "table": 1, "constraint": 2, "view": 3}


def topological_sort_objects(objects: list[CanonicalObject]) -> list[CanonicalObject]:
    """Return non-excluded CanonicalObjects sorted in safe execution dependency order."""
    active = [o for o in objects if not o.excluded]
    by_fqn = {o.source_fqn: o for o in active}

    in_degree: dict[str, int] = {o.source_fqn: 0 for o in active}
    dependents: dict[str, list[str]] = defaultdict(list)

    for obj in active:
        for dep in obj.dependencies or []:
            if dep in by_fqn and dep != obj.source_fqn:
                in_degree[obj.source_fqn] += 1
                dependents[dep].append(obj.source_fqn)

    ready = sorted(
        [fqn for fqn, deg in in_degree.items() if deg == 0],
        key=lambda f: (_TYPE_PRIORITY.get(by_fqn[f].object_type, 99), f),
    )
    queue: deque[str] = deque(ready)
    ordered: list[CanonicalObject] = []

    while queue:
        current = queue.popleft()
        ordered.append(by_fqn[current])
        newly_ready: list[str] = []
        for nxt in dependents[current]:
            in_degree[nxt] -= 1
            if in_degree[nxt] == 0:
                newly_ready.append(nxt)
        for item in sorted(newly_ready, key=lambda f: (_TYPE_PRIORITY.get(by_fqn[f].object_type, 99), f)):
            queue.append(item)

    if len(ordered) != len(active):
        raise ConflictError("Dependency cycle detected among migration objects.")
    return ordered


def build_dependency_graph(
    migration_id: str,
    canonical_objects: list[CanonicalObject],
) -> dict[str, Any]:
    """Build a UI-ready dependency graph (nodes, edges, execution_order) across all canonical objects."""
    nodes: list[dict[str, Any]] = []
    edges: list[dict[str, str]] = []
    seen_edges: set[tuple[str, str, str]] = set()

    def _add_edge(src: str, tgt: str, rel: str) -> None:
        key = (src, tgt, rel)
        if src != tgt and key not in seen_edges:
            seen_edges.add(key)
            edges.append({"source": src, "target": tgt, "relationship": rel})

    active = [o for o in canonical_objects if not o.excluded]
    schema_fqns = {o.source_fqn for o in active if o.object_type == "schema"}
    table_objs = [o for o in active if o.object_type == "table"]
    proc_objs = [o for o in active if o.object_type == "procedure"]

    for obj in active:
        nodes.append(
            {
                "id": obj.source_fqn,
                "label": obj.source_fqn.split(".")[-1],
                "type": obj.object_type,
                "target_fqn": obj.target_fqn,
                "status": obj.compatibility_status,
            }
        )
        for dep in obj.dependencies or []:
            rel = "CONTAINS" if dep in schema_fqns else "DEPENDS_ON"
            _add_edge(dep, obj.source_fqn, rel)

        if obj.object_type not in {"schema", "table"}:
            stmts = (obj.target_schema or {}).get("statements") or []
            src_sql = (obj.source_schema or {}).get("source_sql") or ""
            sql_blob = "\n".join(stmts) + "\n" + (obj.translated_sql or "") + "\n" + src_sql
            for tbl in table_objs:
                if (
                    re.search(re.escape(tbl.source_fqn), sql_blob, re.I)
                    or re.search(re.escape(tbl.target_fqn), sql_blob, re.I)
                ):
                    _add_edge(tbl.source_fqn, obj.source_fqn, "REFERENCED_BY")

        if obj.object_type == "task":
            sql_blob = "\n".join((obj.target_schema or {}).get("statements") or []) + "\n" + ((obj.source_schema or {}).get("source_sql") or "")
            for proc in proc_objs:
                if re.search(re.escape(proc.source_fqn), sql_blob, re.I):
                    _add_edge(proc.source_fqn, obj.source_fqn, "TRIGGERED_BY")

    ordered = [o.source_fqn for o in topological_sort_objects(active)]
    return {
        "migration_id": migration_id,
        "summary": {"total_nodes": len(nodes), "total_edges": len(edges)},
        "nodes": nodes,
        "edges": edges,
        "execution_order": ordered,
    }


def build_dependency_graph_from_discovery(
    migration_id: str,
    raw_metadata: dict[str, Any],
    canonical_objects: list[CanonicalObject] | None = None,
) -> dict[str, Any]:
    """Build dependency graph directly from DiscoverySnapshot raw_metadata (including PK/FK edges)."""
    status_by_fqn = {o.source_fqn: o.compatibility_status for o in (canonical_objects or [])}
    target_by_fqn = {o.source_fqn: o.target_fqn for o in (canonical_objects or [])}

    nodes: list[dict[str, Any]] = []
    edges: list[dict[str, str]] = []
    seen_nodes: set[str] = set()
    seen_edges: set[tuple[str, str, str]] = set()

    def _add_node(fqn: str, obj_type: str) -> None:
        if fqn and fqn not in seen_nodes:
            seen_nodes.add(fqn)
            nodes.append(
                {
                    "id": fqn,
                    "label": fqn.split(".")[-1],
                    "type": obj_type,
                    "target_fqn": target_by_fqn.get(fqn, ""),
                    "status": status_by_fqn.get(fqn, "DISCOVERED"),
                }
            )

    def _add_edge(src: str, tgt: str, rel: str) -> None:
        key = (src, tgt, rel)
        if src and tgt and src != tgt and key not in seen_edges:
            seen_edges.add(key)
            edges.append({"source": src, "target": tgt, "relationship": rel})

    source_db = (raw_metadata.get("databases") or ["default"])[0]
    for sch in raw_metadata.get("schemas", []):
        _add_node(f"{source_db}.{sch}", "schema")

    table_fqns: list[str] = []
    for tbl in raw_metadata.get("tables", []):
        fqn = tbl.get("fqn", "")
        if not fqn:
            continue
        table_fqns.append(fqn)
        _add_node(fqn, "table")
        parts = fqn.split(".")
        if len(parts) >= 2:
            _add_edge(f"{parts[0]}.{parts[1]}", fqn, "CONTAINS")
        for fk in tbl.get("foreign_keys", []):
            ref_tbl = fk.get("ref_table", "")
            if ref_tbl:
                _add_edge(ref_tbl, fqn, "FOREIGN_KEY")

    for view in raw_metadata.get("views", []):
        fqn = view.get("fqn", "")
        if not fqn:
            continue
        _add_node(fqn, "view")
        parts = fqn.split(".")
        if len(parts) >= 2:
            _add_edge(f"{parts[0]}.{parts[1]}", fqn, "CONTAINS")
        sql_blob = view.get("definition_sql") or view.get("sql") or ""
        for t_fqn in table_fqns:
            t_short = t_fqn.split(".")[-1]
            if re.search(rf"\b{re.escape(t_short)}\b", sql_blob, flags=re.IGNORECASE):
                _add_edge(t_fqn, fqn, "REFERENCED_BY")

    for obj in raw_metadata.get("code_objects", []):
        fqn = obj.get("fqn", "")
        obj_type = (obj.get("object_type") or "other").lower()
        if not fqn:
            continue
        if obj_type in {"primary_key", "foreign_key"}:
            raw = obj.get("raw") or {}
            tbl_fqn = raw.get("table_fqn", "")
            _add_node(fqn, obj_type)
            if obj_type == "primary_key" and tbl_fqn:
                _add_edge(tbl_fqn, fqn, "PRIMARY_KEY")
            elif obj_type == "foreign_key":
                ref_tbl = raw.get("ref_table", "")
                if tbl_fqn:
                    _add_edge(tbl_fqn, fqn, "FOREIGN_KEY")
                if tbl_fqn and ref_tbl:
                    _add_edge(ref_tbl, tbl_fqn, "FOREIGN_KEY")
            continue
        _add_node(fqn, obj_type)
        parts = fqn.split(".")
        if len(parts) >= 2:
            _add_edge(f"{parts[0]}.{parts[1]}", fqn, "CONTAINS")
        raw = obj.get("raw") or {}
        sql_blob = "\n".join(
            str(v) for v in (raw.get("body"), raw.get("definition"), raw.get("sql"), raw.get("table_name")) if v
        )
        for t_fqn in table_fqns:
            t_short = t_fqn.split(".")[-1]
            if re.search(rf"\b{re.escape(t_short)}\b", sql_blob, flags=re.IGNORECASE):
                _add_edge(t_fqn, fqn, "REFERENCED_BY")

    return {
        "migration_id": migration_id,
        "summary": {"total_nodes": len(nodes), "total_edges": len(edges)},
        "nodes": nodes,
        "edges": edges,
        "execution_order": [n["id"] for n in nodes],
    }
