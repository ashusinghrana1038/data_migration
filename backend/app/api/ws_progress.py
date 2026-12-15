"""WebSocket endpoint for live migration progress streaming."""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from backend.app.db.models import Migration, PartitionManifest
from backend.app.db.session import get_session_factory

router = APIRouter(tags=["Progress WebSocket"])


@router.websocket("/ws/migrations/{migration_id}/progress")
async def stream_migration_progress(websocket: WebSocket, migration_id: str) -> None:
    await websocket.accept()
    factory = get_session_factory()
    try:
        while True:
            with factory() as db:
                migration = db.get(Migration, migration_id)
                if migration is None:
                    await websocket.send_json({"error": f"Migration '{migration_id}' not found."})
                    await websocket.close(code=1008)
                    return

                partitions = (
                    db.query(PartitionManifest)
                    .filter(PartitionManifest.migration_id == migration_id)
                    .all()
                )
                counts: dict[str, int] = {}
                for p in partitions:
                    counts[p.status] = counts.get(p.status, 0) + 1

                await websocket.send_json(
                    {
                        "migration_id": migration_id,
                        "status": migration.status,
                        "current_step": migration.current_step,
                        "partition_summary": counts,
                    }
                )
                if migration.status in {"COMPLETED", "FAILED", "CANCELLED"}:
                    await websocket.close(code=1000)
                    return

            await asyncio.sleep(1.0)
    except WebSocketDisconnect:
        return
