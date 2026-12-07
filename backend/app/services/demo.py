"""Keeps the public demo workspace clean.

While one-click demo login is on, every visitor shares the SkyPath demo workspace. Two jobs undo what
visitors change (see jobs.py):

- `cleanup_demo_uploads` (hourly): datasets and models that visitors uploaded or trained are removed
  after DEMO_UPLOAD_TTL_HOURS, and the sample dataset / pre-built model become active again.
- `reset_demo_workspace` (nightly): the whole demo workspace goes back to its first-start state —
  sample data, pre-built model, the example experiment EXP-001, default settings.

Workspaces that people create by registering are never touched.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Optional

from sqlalchemy.orm import Session

from ..auth import log_audit
from ..config import DATASETS_DIR, MODELS_DIR
from ..models import AgentRun, Campaign, DatasetSnapshot, Experiment, TrainedModel, WeeklyReport, Workspace
from .runtime_cache import invalidate_dataset_cache
from .seed import create_example_campaign, create_seed_exp001

DEMO_SLUG = "skypath-ota"
DEMO_DEFAULTS = {
    "name": "SkyPath Airlines & OTA",
    "currency": "USD",
    "avg_booking_value": 420.0,
    "gross_margin_pct": 12.0,
    "min_group_size": 300,
    "default_weeks": 4.0,
    "llm_provider": None,
    "llm_api_key": None,
    "llm_model": None,
    "llm_base_url": None,
    "hours_per_report": 3.0,
    "staff_cost_per_hour": 25.0,
    "action_settings_json": None,
}


def _aware(d: Optional[datetime]) -> Optional[datetime]:
    if d is None:
        return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def _remove_file(path_str: str, folder: Path) -> None:
    """Deletes a stored file, but only inside the app's own storage folder."""
    try:
        p = Path(path_str).resolve()
        if folder.resolve() in p.parents and p.is_file():
            p.unlink()
    except OSError:
        pass


def get_demo_workspace(db: Session) -> Optional[Workspace]:
    return db.query(Workspace).filter(Workspace.slug == DEMO_SLUG).first()


def _sample_and_prebuilt(db: Session, ws: Workspace) -> tuple[Optional[DatasetSnapshot], Optional[TrainedModel]]:
    sample = (
        db.query(DatasetSnapshot)
        .filter(DatasetSnapshot.workspace_id == ws.id, DatasetSnapshot.is_sample.is_(True), DatasetSnapshot.name == "customer_booking.csv")
        .order_by(DatasetSnapshot.id.asc())
        .first()
    )
    prebuilt = (
        db.query(TrainedModel)
        .filter(TrainedModel.workspace_id == ws.id, TrainedModel.is_prebuilt.is_(True))
        .order_by(TrainedModel.id.asc())
        .first()
    )
    return sample, prebuilt


def _delete_dataset(db: Session, snap: DatasetSnapshot) -> None:
    _remove_file(snap.file_path, DATASETS_DIR)
    invalidate_dataset_cache(snap.id)
    db.delete(snap)


def _delete_model(db: Session, tm: TrainedModel) -> None:
    _remove_file(tm.model_path, MODELS_DIR)
    db.delete(tm)


def cleanup_demo_uploads(db: Session, ttl_hours: float, now: Optional[datetime] = None) -> int:
    """Removes visitor uploads older than ttl_hours from the demo workspace. Returns how many were removed."""
    ws = get_demo_workspace(db)
    if not ws:
        return 0
    now = now or datetime.now(timezone.utc)
    cutoff = now - timedelta(hours=ttl_hours)
    sample, prebuilt = _sample_and_prebuilt(db, ws)
    removed = 0
    for snap in db.query(DatasetSnapshot).filter(DatasetSnapshot.workspace_id == ws.id).all():
        if sample is not None and snap.id == sample.id:
            continue
        created = _aware(snap.created_at)
        if created is not None and created < cutoff:
            if ws.active_dataset_id == snap.id:
                ws.active_dataset_id = sample.id if sample else None
            _delete_dataset(db, snap)
            removed += 1
    for tm in db.query(TrainedModel).filter(TrainedModel.workspace_id == ws.id).all():
        if prebuilt is not None and tm.id == prebuilt.id:
            continue
        created = _aware(tm.created_at)
        if created is not None and created < cutoff:
            if ws.active_model_id == tm.id:
                ws.active_model_id = prebuilt.id if prebuilt else None
            _delete_model(db, tm)
            removed += 1
    if removed:
        log_audit(
            db,
            workspace_id=ws.id,
            actor_name="System",
            actor_role="system",
            action="DEMO_UPLOADS_REMOVED",
            entity_type="workspace",
            entity_ref=ws.slug,
            detail=f"Removed {removed} visitor upload(s) older than {ttl_hours:g} h from the public demo workspace.",
        )
    db.commit()
    return removed


def reset_demo_workspace(db: Session) -> dict:
    """Puts the demo workspace back to its first-start state."""
    ws = get_demo_workspace(db)
    if not ws:
        return {"reset": False, "reason": "No demo workspace."}
    sample, prebuilt = _sample_and_prebuilt(db, ws)

    removed_datasets = 0
    for snap in db.query(DatasetSnapshot).filter(DatasetSnapshot.workspace_id == ws.id).all():
        if sample is None or snap.id != sample.id:
            _delete_dataset(db, snap)
            removed_datasets += 1
    removed_models = 0
    for tm in db.query(TrainedModel).filter(TrainedModel.workspace_id == ws.id).all():
        if prebuilt is None or tm.id != prebuilt.id:
            _delete_model(db, tm)
            removed_models += 1

    if sample is not None:
        sample.min_n = 300
        sample.weeks_covered = 4.0
        invalidate_dataset_cache(sample.id)

    removed_experiments = db.query(Experiment).filter(Experiment.workspace_id == ws.id).delete()
    db.query(AgentRun).filter(AgentRun.workspace_id == ws.id).delete()
    db.query(WeeklyReport).filter(WeeklyReport.workspace_id == ws.id).delete()
    db.query(Campaign).filter(Campaign.workspace_id == ws.id).delete()

    for k, v in DEMO_DEFAULTS.items():
        setattr(ws, k, v)
    ws.active_dataset_id = sample.id if sample else None
    ws.active_model_id = prebuilt.id if prebuilt else None
    db.add(create_seed_exp001(ws.id, ws.active_dataset_id))
    db.add(create_example_campaign(ws.id, ws.active_dataset_id, ws.active_model_id))

    summary = {
        "reset": True,
        "removed_datasets": removed_datasets,
        "removed_models": removed_models,
        "removed_experiments": int(removed_experiments or 0),
    }
    log_audit(
        db,
        workspace_id=ws.id,
        actor_name="System",
        actor_role="system",
        action="DEMO_WORKSPACE_RESET",
        entity_type="workspace",
        entity_ref=ws.slug,
        detail=(
            f"Public demo restored: {summary['removed_datasets']} dataset(s), {summary['removed_models']} model(s) and "
            f"{summary['removed_experiments']} experiment(s) removed; EXP-001 and default settings restored."
        ),
    )
    db.commit()
    return summary
