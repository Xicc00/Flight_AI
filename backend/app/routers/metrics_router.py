"""Pilot metrics (Lean Canvas key metrics) and model / data health."""

from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..auth import WorkspaceContext, get_workspace_context
from ..database import get_db
from ..models import AgentRun, Campaign, DatasetSnapshot, Experiment, TrainedModel, WeeklyReport
from ..services.analytics_engine import DIMS_META
from ..services.guards import ai_guard
from ..services.pilot_metrics import compute_pilot_metrics, data_drift, model_health_verdict, ranking_quality
from ..services.runtime_cache import get_parsed_dataset, get_scored_dataset

router = APIRouter(prefix="/api/metrics", tags=["metrics"])


def _exp_dict(e: Experiment) -> dict[str, Any]:
    result = None
    if e.control_attempts and e.variant_attempts:
        result = {"cn": e.control_attempts, "cb": e.control_bookings or 0, "vn": e.variant_attempts, "vb": e.variant_bookings or 0}
    return {
        "exp_code": e.exp_code,
        "pattern_label": e.pattern_label,
        "status": e.status,
        "source": e.source,
        "agent_run_id": e.agent_run_id,
        "is_demo": bool(e.is_demo),
        "weekly_attempts": e.weekly_attempts,
        "approval_note": e.approval_note,
        "created_at": e.created_at,
        "result": result,
    }


@router.get("/pilot")
def pilot_metrics(ctx: WorkspaceContext = Depends(get_workspace_context), db: Session = Depends(get_db)):
    ws = ctx.workspace
    exps = [_exp_dict(e) for e in db.query(Experiment).filter(Experiment.workspace_id == ws.id).all()]
    runs = [
        {"id": r.id, "mode": r.mode, "created_at": r.created_at}
        for r in db.query(AgentRun).filter(AgentRun.workspace_id == ws.id).all()
    ]
    reports = [
        {"id": r.id, "created_at": r.created_at, "week_label": r.week_label, "source": r.source}
        for r in db.query(WeeklyReport).filter(WeeklyReport.workspace_id == ws.id).all()
    ]
    hours = ws.hours_per_report if ws.hours_per_report is not None else 3.0
    cost = ws.staff_cost_per_hour if ws.staff_cost_per_hour is not None else 25.0
    from .actions_router import serialize_campaign

    camps = [serialize_campaign(c) for c in db.query(Campaign).filter(Campaign.workspace_id == ws.id).all()]
    out = compute_pilot_metrics(exps, runs, reports, hours, cost, campaigns=camps)
    out["ai_usage"] = ai_guard.usage(f"user:{ctx.user.id}")
    out["currency"] = ws.currency
    return out


@router.get("/model-health")
def model_health(ctx: WorkspaceContext = Depends(get_workspace_context), db: Session = Depends(get_db)):
    """Does the active model still rank the active export well, and has the traveler mix moved since training?"""
    ws = ctx.workspace
    snap = db.query(DatasetSnapshot).filter(DatasetSnapshot.id == ws.active_dataset_id, DatasetSnapshot.workspace_id == ws.id).first()
    model_row = None
    if ws.active_model_id:
        model_row = db.query(TrainedModel).filter(TrainedModel.id == ws.active_model_id, TrainedModel.workspace_id == ws.id).first()
    if not snap or not model_row:
        return {"available": False, "message": "Load a dataset and activate a model first."}

    ds = get_parsed_dataset(snap)
    if ds.get("blocked"):
        return {"available": False, "message": "The active dataset failed the data check."}
    _forest, scored = get_scored_dataset(snap, model_row)
    if scored is None:
        return {"available": False, "message": "The active model could not score this dataset."}

    scores = [float(x) for x in scored["scores"]]
    outcomes = [int(r["y"]) for r in ds["records"]]
    current = ranking_quality(scores, outcomes)
    same_data = model_row.dataset_id == snap.id

    drift: list[dict[str, Any]] = []
    train_label = None
    if not same_data and model_row.dataset_id:
        train_snap = db.query(DatasetSnapshot).filter(DatasetSnapshot.id == model_row.dataset_id, DatasetSnapshot.workspace_id == ws.id).first()
        if train_snap:
            train_ds = get_parsed_dataset(train_snap)
            if not train_ds.get("blocked") and train_ds.get("records"):
                drift = data_drift(train_ds["records"], ds["records"], {k: v["label"] for k, v in DIMS_META.items()})
                train_label = f"{train_snap.name} ({train_snap.period_label})"
    worst = drift[0]["psi"] if drift else 0.0

    try:
        deciles = json.loads(model_row.decile_rates_json or "[]")
    except ValueError:
        deciles = []
    return {
        "available": True,
        "model": {
            "id": model_row.id,
            "name": model_row.name,
            "version_tag": model_row.version_tag,
            "holdout_auc": model_row.roc_auc,
            "holdout_top20_rate": model_row.top20_booking_rate,
            "holdout_base_rate": model_row.test_base_rate,
            "holdout_rows": model_row.test_rows,
            "holdout_deciles": deciles,
            "trained_on": train_label,
        },
        "dataset": {"id": snap.id, "name": snap.name, "period_label": snap.period_label, "rows": ds["usable_rows"]},
        "current": current,
        "same_data_as_training": same_data,
        "drift": drift,
        "verdict": model_health_verdict(model_row.roc_auc, current.get("auc"), same_data, worst),
    }
