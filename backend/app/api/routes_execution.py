"""Step 6: Execution, status, partition manifests, retry, and logs endpoints."""

from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, Depends, status
from sqlalchemy.orm import Session

from backend.app.api.schemas import ActionAcceptedResponse
from backend.app.core.exceptions import ConflictError, NotFoundError
from backend.app.db.models import (
    ExecutionLog,
    Migration,
    MigrationStatus,
    PartitionManifest,
)
from backend.app.db.session import get_db, get_session_factory
from backend.app.engine.execution.orchestrator import MigrationOrchestrator

router = APIRouter(prefix="/migrations/{migration_id}", tags=["Execution"])


def _run_in_background(
    migration_id: str, retry_only: bool, wave_number: int | None = None
) -> None:
    factory = get_session_factory()
    with factory() as db:
        migration = db.get(Migration, migration_id)
        if migration is not None:
            MigrationOrchestrator().execute(migration, db, retry_only=retry_only, wave_number=wave_number)


@router.post("/execute", response_model=ActionAcceptedResponse, status_code=status.HTTP_202_ACCEPTED)
def execute_migration(
    migration_id: str,
    background_tasks: BackgroundTasks,
    wave_number: int | None = None,
    db: Session = Depends(get_db),
) -> ActionAcceptedResponse:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    if migration.status != MigrationStatus.APPROVED.value and wave_number is None:
        raise ConflictError(
            f"Migration must be APPROVED before execution (current status: '{migration.status}')."
        )
    background_tasks.add_task(_run_in_background, migration_id, False, wave_number)
    return ActionAcceptedResponse(
        migration_id=migration_id,
        status=MigrationStatus.RUNNING.value,
        message="Migration execution started.",
        details={"wave_number": wave_number} if wave_number is not None else {},
    )


@router.get("/status")
def get_migration_status(migration_id: str, db: Session = Depends(get_db)) -> dict:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    partitions = (
        db.query(PartitionManifest).filter(PartitionManifest.migration_id == migration_id).all()
    )
    summary: dict[str, int] = {}
    by_table: dict[str, list[PartitionManifest]] = {}
    rows_migrated = 0
    for p in partitions:
        summary[p.status] = summary.get(p.status, 0) + 1
        by_table.setdefault(p.table_fqn, []).append(p)
        if p.status == "LOADED":
            rows_migrated += int(p.row_count or 0)

    from backend.app.db.models import CanonicalObject, MigrationWave

    waves = db.query(MigrationWave).filter(MigrationWave.migration_id == migration_id).all()
    planned_tables = [t for w in waves for t in (w.tables or [])]
    tables_migrated = 0
    tables_running = 0
    tables_failed = 0
    tables_pending = 0
    for tbl in planned_tables:
        t_parts = by_table.get(tbl, [])
        if any(p.status == "FAILED" for p in t_parts):
            tables_failed += 1
        elif t_parts and all(p.status == "LOADED" for p in t_parts):
            tables_migrated += 1
        elif any(p.status in {"EXTRACTED", "STAGED", "LOADING"} for p in t_parts):
            tables_running += 1
        else:
            tables_pending += 1

    waves_completed = 0
    waves_running = 0
    for w in waves:
        w_tables = [t for t in (w.tables or []) if t in by_table]
        w_status = (w.status or "").upper()
        if w_status in {"COMPLETED", "SUCCEEDED"} or (
            w_tables and all(by_table[t] and all(p.status == "LOADED" for p in by_table[t]) for t in w_tables)
        ):
            waves_completed += 1
        elif w_status in {"RUNNING", "IN_PROGRESS"} or (
            w_tables and any(any(p.status in {"RUNNING", "STAGED"} for p in by_table[t]) for t in w_tables)
        ):
            waves_running += 1
    waves_pending = max(0, len(waves) - waves_completed - waves_running)

    blocked_objects = (
        db.query(CanonicalObject)
        .filter(CanonicalObject.migration_id == migration_id)
        .all()
    )
    obj_by_fqn = {o.source_fqn.upper(): o for o in blocked_objects}
    bytes_migrated = 0
    total_planned_bytes = 0
    for tbl in planned_tables:
        obj = obj_by_fqn.get(tbl.upper())
        tbl_bytes = int((obj.source_schema or {}).get("size_bytes", 0)) if obj else 0
        total_planned_bytes += tbl_bytes
        t_parts = by_table.get(tbl, [])
        if t_parts and all(p.status == "LOADED" for p in t_parts):
            bytes_migrated += tbl_bytes
    blocked_count = sum(
        1
        for o in blocked_objects
        if (o.compatibility_status or "").upper() in {"UNSUPPORTED", "MANUAL", "SKIPPED"}
    )

    return {
        "migration_id": migration_id,
        "status": migration.status,
        "current_step": migration.current_step,
        "error_message": migration.error_message,
        "partition_summary": summary,
        "execution_kpis": {
            "tables_migrated": tables_migrated,
            "tables_running": tables_running,
            "tables_pending": tables_pending,
            "tables_failed": tables_failed,
            "total_planned_tables": len(planned_tables),
            "rows_migrated": rows_migrated,
            "bytes_migrated": bytes_migrated,
            "total_planned_bytes": total_planned_bytes,
            "waves_completed": waves_completed,
            "waves_running": waves_running,
            "waves_pending": waves_pending,
            "total_waves": len(waves),
            "blocked_objects": blocked_count,
        },
    }


@router.get("/partitions")
def list_partitions(migration_id: str, db: Session = Depends(get_db)) -> list[dict]:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    parts = (
        db.query(PartitionManifest)
        .filter(PartitionManifest.migration_id == migration_id)
        .order_by(PartitionManifest.table_fqn, PartitionManifest.partition_index)
        .all()
    )
    return [
        {
            "id": p.id,
            "table_fqn": p.table_fqn,
            "partition_index": p.partition_index,
            "range_start": p.range_start,
            "range_end": p.range_end,
            "staging_uri": p.staging_uri,
            "row_count": p.row_count,
            "status": p.status,
            "retry_count": p.retry_count,
            "error_message": p.error_message,
        }
        for p in parts
    ]


@router.post("/retry", response_model=ActionAcceptedResponse, status_code=status.HTTP_202_ACCEPTED)
def retry_failed_partitions(
    migration_id: str,
    background_tasks: BackgroundTasks,
    wave_number: int | None = None,
    db: Session = Depends(get_db),
) -> ActionAcceptedResponse:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    background_tasks.add_task(_run_in_background, migration_id, True, wave_number)
    return ActionAcceptedResponse(
        migration_id=migration_id,
        status=MigrationStatus.RUNNING.value,
        message="Partition-level retry started.",
    )


@router.post("/cancel")
def cancel_migration(migration_id: str, db: Session = Depends(get_db)) -> dict:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    if migration.status in {MigrationStatus.COMPLETED.value, MigrationStatus.CANCELLED.value}:
        raise ConflictError(f"Migration is already '{migration.status}'.")
    migration.status = MigrationStatus.CANCELLED.value
    db.commit()
    return {"migration_id": migration_id, "status": migration.status}


@router.get("/logs")
def get_execution_logs(migration_id: str, db: Session = Depends(get_db)) -> list[dict]:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    logs = (
        db.query(ExecutionLog)
        .filter(ExecutionLog.migration_id == migration_id)
        .order_by(ExecutionLog.created_at.asc())
        .all()
    )
    return [
        {
            "id": entry.id,
            "step": entry.step,
            "table_fqn": entry.table_fqn,
            "level": entry.level,
            "message": entry.message,
            "created_at": entry.created_at,
        }
        for entry in logs
    ]


@router.post("/cdc/sync")
def trigger_cdc_sync(migration_id: str, db: Session = Depends(get_db)) -> dict:
    """Run an incremental/CDC delta sync cycle for all non-excluded tables."""
    from backend.app.engine.cdc.cdc_service import CdcService

    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    results = CdcService().sync_migration(migration, db)
    return {
        "migration_id": migration_id,
        "tables_synced": len(results),
        "rows_upserted": sum(r["rows_upserted"] for r in results),
        "results": results,
    }


@router.get("/cdc/status")
def get_cdc_status(migration_id: str, db: Session = Depends(get_db)) -> list[dict]:
    """Return per-table CDC checkpoints, watermarks, and row counts."""
    from backend.app.db.models import CdcCheckpoint

    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    cps = (
        db.query(CdcCheckpoint)
        .filter(CdcCheckpoint.migration_id == migration_id)
        .order_by(CdcCheckpoint.table_fqn.asc())
        .all()
    )
    return [
        {
            "id": cp.id,
            "table_fqn": cp.table_fqn,
            "provider_type": cp.provider_type,
            "watermark_column": cp.watermark_column,
            "last_offset_or_watermark": cp.last_offset_or_watermark,
            "last_synced_at": cp.last_synced_at,
            "rows_upserted": cp.rows_upserted,
            "rows_deleted": cp.rows_deleted,
            "status": cp.status,
        }
        for cp in cps
    ]
