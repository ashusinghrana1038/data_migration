"""WebSocket endpoint for streaming AutoMapper AI agent mappings per table."""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from backend.app.api.routes_mappings import _human_bytes, _size_class
from backend.app.db.models import CanonicalObject, DiscoverySnapshot, Migration
from backend.app.db.session import get_session_factory
from backend.app.engine.mapping.compatibility_engine import CompatibilityEngine

router = APIRouter(tags=["Mappings WebSocket"])


@router.websocket("/ws/migrations/{migration_id}/mappings")
async def stream_automapper_mappings(websocket: WebSocket, migration_id: str) -> None:
    """Run AutoMapper AI agent and stream each table's mapping as a separate WS message."""
    await websocket.accept()
    factory = get_session_factory()
    loop = asyncio.get_running_loop()
    queue: asyncio.Queue[dict | None] = asyncio.Queue()

    def _on_object_mapped(obj: CanonicalObject) -> None:
        if obj.object_type != "table":
            return
        target_schema = obj.target_schema or {}
        source_schema = obj.source_schema or {}
        size_bytes = int(source_schema.get("size_bytes", 0) or 0)
        cols = target_schema.get("columns", [])
        payload = {
            "event": "mapping_generated",
            "id": obj.id,
            "migration_id": migration_id,
            "object_type": obj.object_type,
            "source_fqn": obj.source_fqn,
            "target_fqn": obj.target_fqn,
            "row_count": source_schema.get("row_count", 0),
            "size_bytes": size_bytes,
            "size_human": _human_bytes(size_bytes),
            "size_class": _size_class(size_bytes),
            "target_schema": target_schema,
            "warnings": obj.warnings or [],
            "excluded": bool(obj.excluded),
            "compatibility_status": obj.compatibility_status,
            "confidence": target_schema.get("confidence"),
            "table_reasoning": target_schema.get("table_reasoning"),
            "columns_count": len(cols),
            "columns": [
                {
                    "name": c.get("name"),
                    "target_name": c.get("target_name"),
                    "source_type": c.get("source_type"),
                    "target_type": c.get("target_type"),
                    "compatibility_status": c.get("compatibility_status"),
                    "confidence": c.get("confidence"),
                    "reasoning": c.get("confidence_reason"),
                    "unmapped_reason": c.get("unmapped_reason"),
                }
                for c in cols
            ],
        }
        loop.call_soon_threadsafe(queue.put_nowait, payload)

    def _run_sync() -> None:
        try:
            with factory() as db:
                migration = db.get(Migration, migration_id)
                if migration is None:
                    loop.call_soon_threadsafe(
                        queue.put_nowait,
                        {"event": "error", "detail": f"Migration '{migration_id}' not found."},
                    )
                    return

                snap = (
                    db.query(DiscoverySnapshot)
                    .filter(
                        DiscoverySnapshot.migration_id == migration_id,
                        DiscoverySnapshot.side == "source",
                    )
                    .order_by(DiscoverySnapshot.captured_at.desc())
                    .first()
                )
                if snap is None:
                    loop.call_soon_threadsafe(
                        queue.put_nowait,
                        {"event": "error", "detail": "Run discovery before running AutoMapper."},
                    )
                    return

                objects = CompatibilityEngine().analyze(
                    migration,
                    snap.raw_metadata,
                    db,
                    on_object_mapped=_on_object_mapped,
                )
                tables = [o for o in objects if o.object_type == "table"]
                loop.call_soon_threadsafe(
                    queue.put_nowait,
                    {
                        "event": "completed",
                        "migration_id": migration_id,
                        "status": migration.status,
                        "total_mapped": len(objects),
                        "tables_mapped": len(tables),
                    },
                )
        except Exception as exc:
            detail = getattr(exc, "message", None) or str(exc)
            loop.call_soon_threadsafe(
                queue.put_nowait,
                {"event": "error", "detail": detail},
            )
        finally:
            loop.call_soon_threadsafe(queue.put_nowait, None)

    worker = asyncio.create_task(asyncio.to_thread(_run_sync))
    try:
        while True:
            msg = await queue.get()
            if msg is None:
                break
            await websocket.send_json(msg)
            if msg.get("event") in {"completed", "error"}:
                close_code = 1000 if msg.get("event") == "completed" else 1008
                await websocket.close(code=close_code)
                break
    except WebSocketDisconnect:
        pass
    finally:
        if not worker.done():
            await worker
