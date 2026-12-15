"""Wave Service: splits a MigrationPlan into Pilot + dependency-ordered execution waves."""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy.orm import Session

from backend.app.core.exceptions import ConflictError, NotFoundError
from backend.app.db.models import CanonicalObject, Migration, MigrationPlan, MigrationWave
from backend.app.engine.mapping.dependency_graph import topological_sort_objects


class WaveService:
    """Generates, approves, and tracks Pilot + dependency-ordered execution waves."""

    def generate_waves(
        self,
        migration: Migration,
        db: Session,
        *,
        max_tables_per_wave: int = 5,
    ) -> list[MigrationWave]:
        plan = (
            db.query(MigrationPlan)
            .filter(MigrationPlan.migration_id == migration.id)
            .order_by(MigrationPlan.version.desc())
            .first()
        )
        if plan is None:
            raise ConflictError("Generate a migration plan before generating waves.")

        objects = (
            db.query(CanonicalObject).filter(CanonicalObject.migration_id == migration.id).all()
        )
        ordered = [
            o
            for o in topological_sort_objects(objects)
            if o.object_type == "table" and not o.excluded and (o.compatibility_status or "").upper() not in {"UNSUPPORTED", "MANUAL", "SKIPPED"}
        ]
        if not ordered:
            raise ConflictError("No migratable tables available to assign to waves.")

        # Build FK parent map from DiscoverySnapshot tables & table dependencies
        fk_parents: dict[str, set[str]] = {o.source_fqn: set() for o in ordered}
        table_fqns = set(fk_parents.keys())
        from backend.app.db.models import DiscoverySnapshot

        snap = (
            db.query(DiscoverySnapshot)
            .filter(DiscoverySnapshot.migration_id == migration.id, DiscoverySnapshot.side == "source")
            .order_by(DiscoverySnapshot.captured_at.desc())
            .first()
        )
        if snap and snap.raw_metadata:
            for tbl_meta in snap.raw_metadata.get("tables", []):
                tbl = str(tbl_meta.get("fqn", "")).upper()
                for fk in tbl_meta.get("foreign_keys", []):
                    ref = str(fk.get("ref_table", "")).upper()
                    if tbl in fk_parents and ref in table_fqns and tbl != ref:
                        fk_parents[tbl].add(ref)
        for o in ordered:
            for dep in o.dependencies or []:
                if dep in table_fqns and dep != o.source_fqn:
                    fk_parents[o.source_fqn].add(dep)

        db.query(MigrationWave).filter(MigrationWave.migration_id == migration.id).delete()

        waves: list[MigrationWave] = []
        if len(ordered) == 1:
            waves.append(
                MigrationWave(
                    migration_id=migration.id,
                    plan_id=plan.id,
                    wave_number=1,
                    name="Wave 1 (Pilot)",
                    tables=[ordered[0].source_fqn],
                    status="PENDING",
                )
            )
        else:
            # Pilot wave picks the smallest dependency-free table by row_count
            indep = [o for o in ordered if not fk_parents.get(o.source_fqn)]
            pilot_pool = indep or ordered
            pilot = min(pilot_pool, key=lambda o: int(o.source_schema.get("row_count", 0)))
            waves.append(
                MigrationWave(
                    migration_id=migration.id,
                    plan_id=plan.id,
                    wave_number=1,
                    name="Wave 1 (Pilot)",
                    tables=[pilot.source_fqn],
                    status="PENDING",
                )
            )
            assigned = {pilot.source_fqn}
            remaining = [o for o in ordered if o.source_fqn != pilot.source_fqn]
            wave_num = 2
            while remaining:
                ready = [
                    o
                    for o in remaining
                    if fk_parents.get(o.source_fqn, set()).issubset(assigned)
                ]
                if not ready:
                    ready = remaining[:max_tables_per_wave]
                batch = ready[:max_tables_per_wave]
                waves.append(
                    MigrationWave(
                        migration_id=migration.id,
                        plan_id=plan.id,
                        wave_number=wave_num,
                        name=f"Wave {wave_num}",
                        tables=[o.source_fqn for o in batch],
                        status="PENDING",
                    )
                )
                assigned.update(o.source_fqn for o in batch)
                remaining = [o for o in remaining if o.source_fqn not in assigned]
                wave_num += 1

        db.add_all(waves)
        db.commit()
        for w in waves:
            db.refresh(w)
        return waves

    def list_waves(self, migration_id: str, db: Session) -> list[MigrationWave]:
        return (
            db.query(MigrationWave)
            .filter(MigrationWave.migration_id == migration_id)
            .order_by(MigrationWave.wave_number.asc())
            .all()
        )

    def approve_wave(
        self,
        migration_id: str,
        wave_number: int,
        approved_by: str,
        db: Session,
    ) -> MigrationWave:
        wave = (
            db.query(MigrationWave)
            .filter(
                MigrationWave.migration_id == migration_id,
                MigrationWave.wave_number == wave_number,
            )
            .first()
        )
        if wave is None:
            raise NotFoundError(f"Wave {wave_number} not found for migration '{migration_id}'.")
        if wave.status == "COMPLETED":
            raise ConflictError(f"Wave {wave_number} is already COMPLETED.")

        wave.status = "APPROVED"
        wave.approved_by = approved_by
        wave.approved_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(wave)
        return wave
