"""Step 5: Migration Plan generation and human approval endpoints."""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, BackgroundTasks, Depends
from sqlalchemy.orm import Session

from backend.app.api.routes_execution import _run_in_background
from backend.app.api.schemas import ActionAcceptedResponse, PlanApproveRequest, WaveApproveRequest
from backend.app.core.exceptions import ConflictError, NotFoundError
from backend.app.db.models import Migration, MigrationPlan, MigrationStatus
from backend.app.db.session import get_db
from backend.app.engine.planning.planner import MigrationPlanner
from backend.app.engine.planning.wave_service import WaveService

router = APIRouter(prefix="/migrations/{migration_id}", tags=["Plans & Waves"])


@router.post("/plan", response_model=ActionAcceptedResponse)
def generate_plan(migration_id: str, db: Session = Depends(get_db)) -> ActionAcceptedResponse:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    plan = MigrationPlanner().generate_plan(migration, db)
    waves = WaveService().list_waves(migration_id, db)
    return ActionAcceptedResponse(
        migration_id=migration_id,
        status=migration.status,
        message=f"Generated migration plan version {plan.version} with {len(waves)} wave(s).",
        details={
            "plan_id": plan.id,
            "version": plan.version,
            "steps": len(plan.execution_steps),
            "waves": len(waves),
        },
    )


@router.get("/plan")
def get_latest_plan(migration_id: str, db: Session = Depends(get_db)) -> dict | None:
    plan = (
        db.query(MigrationPlan)
        .filter(MigrationPlan.migration_id == migration_id)
        .order_by(MigrationPlan.version.desc())
        .first()
    )
    if plan is None:
        return None

    from backend.app.db.models import CanonicalObject

    canonical = db.query(CanonicalObject).filter(CanonicalObject.migration_id == migration_id).all()
    risks: list[dict] = []
    excluded_objects: list[dict] = []
    for o in canonical:
        if o.excluded:
            excluded_objects.append(
                {
                    "object_type": o.object_type,
                    "source_fqn": o.source_fqn,
                    "target_fqn": o.target_fqn,
                    "compatibility_status": o.compatibility_status,
                }
            )
            continue
        if (o.compatibility_status or "").upper() == "UNSUPPORTED":
            if o.object_type == "table":
                risks.append(
                    {
                        "level": "BLOCKER",
                        "category": "UNSUPPORTED_TYPE",
                        "object": o.source_fqn,
                        "message": "; ".join(o.warnings or []) or f"{o.object_type.upper()} contains unsupported column types.",
                        "mitigation": "Exclude this table in Mappings before execution.",
                    }
                )
            else:
                level = "HIGH" if o.object_type in {"procedure", "function"} else "MEDIUM"
                risks.append(
                    {
                        "level": level,
                        "category": f"UNSUPPORTED_{o.object_type.upper()}",
                        "object": o.source_fqn,
                        "message": "; ".join(o.warnings or []) or f"{o.object_type.upper()} is not migrated automatically.",
                        "mitigation": "Review and convert manually in Databricks.",
                    }
                )
        elif o.compatibility_status == "MANUAL":
            level = "HIGH" if o.object_type in {"procedure", "function", "table"} else "MEDIUM"
            risks.append(
                {
                    "level": level,
                    "category": f"MANUAL_{o.object_type.upper()}",
                    "object": o.source_fqn,
                    "message": "; ".join(o.warnings or []) or f"{o.object_type.upper()} is not migrated automatically.",
                    "mitigation": "Review and convert manually in Databricks.",
                }
            )
        elif o.warnings:
            risks.append(
                {
                    "level": "MEDIUM" if o.object_type in {"procedure", "function", "view"} else "LOW",
                    "category": f"{o.object_type.upper()}_WARNING",
                    "object": o.source_fqn,
                    "message": "; ".join(o.warnings),
                    "mitigation": "Verify converted SQL/types after deployment.",
                }
            )

    total_source_bytes = sum(int(o.source_schema.get("size_bytes", 0)) for o in canonical if o.object_type == "table")
    from backend.app.api.routes_discovery import _human_bytes

    blockers_count = sum(1 for r in risks if r["level"] == "BLOCKER")
    return {
        "id": plan.id,
        "migration_id": plan.migration_id,
        "version": plan.version,
        "execution_steps": plan.execution_steps,
        "partition_strategies": plan.partition_strategies,
        "risks": risks,
        "excluded_objects": excluded_objects,
        "blockers_count": blockers_count,
        "summary": {
            "total_source_bytes": total_source_bytes,
            "total_source_human": _human_bytes(total_source_bytes),
            "estimated_duration_minutes": max(1, round(total_source_bytes / (50 * 1024 * 1024), 1)),
        },
        "is_approved": plan.is_approved,
        "approved_by": plan.approved_by,
        "approved_at": plan.approved_at,
        "created_at": plan.created_at,
    }


@router.post("/plan/approve")
def approve_plan(
    migration_id: str,
    payload: PlanApproveRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
) -> dict:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    plan = (
        db.query(MigrationPlan)
        .filter(MigrationPlan.migration_id == migration_id)
        .order_by(MigrationPlan.version.desc())
        .first()
    )
    if plan is None:
        raise NotFoundError(f"No plan found for migration '{migration_id}'.")
    if plan.is_approved:
        raise ConflictError(f"Plan version {plan.version} is already approved.")

    plan.is_approved = True
    plan.approved_by = payload.approved_by
    plan.approved_at = datetime.now(timezone.utc)
    migration.status = MigrationStatus.APPROVED.value
    migration.current_step = 5
    db.commit()

    if payload.auto_execute:
        background_tasks.add_task(_run_in_background, migration_id, False)

    return {
        "migration_id": migration_id,
        "plan_id": plan.id,
        "version": plan.version,
        "status": MigrationStatus.RUNNING.value if payload.auto_execute else migration.status,
        "approved_by": plan.approved_by,
        "execution_started": payload.auto_execute,
    }


@router.post("/waves/generate")
def generate_waves(
    migration_id: str,
    max_tables_per_wave: int = 5,
    db: Session = Depends(get_db),
) -> list[dict]:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    waves = WaveService().generate_waves(migration, db, max_tables_per_wave=max_tables_per_wave)
    return [
        {
            "id": w.id,
            "wave_number": w.wave_number,
            "name": w.name,
            "tables": w.tables,
            "status": w.status,
        }
        for w in waves
    ]


@router.get("/waves")
def list_waves(migration_id: str, db: Session = Depends(get_db)) -> list[dict]:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    return [
        {
            "id": w.id,
            "wave_number": w.wave_number,
            "name": w.name,
            "tables": w.tables,
            "status": w.status,
            "approved_by": w.approved_by,
            "approved_at": w.approved_at,
        }
        for w in WaveService().list_waves(migration_id, db)
    ]


@router.post("/waves/{wave_number}/approve")
def approve_wave(
    migration_id: str,
    wave_number: int,
    payload: WaveApproveRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
) -> dict:
    wave = WaveService().approve_wave(migration_id, wave_number, payload.approved_by, db)
    if payload.auto_execute:
        background_tasks.add_task(_run_in_background, migration_id, False, wave_number)
    return {
        "migration_id": migration_id,
        "wave_number": wave.wave_number,
        "status": "RUNNING" if payload.auto_execute else wave.status,
        "approved_by": wave.approved_by,
    }
