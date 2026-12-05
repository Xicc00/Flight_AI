from typing import Any, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..auth import WorkspaceContext, get_workspace_context
from ..database import get_db
from ..models import DatasetSnapshot, Experiment, TrainedModel
from ..services.analytics_engine import (
    DIMS_META,
    LIFTS,
    build_rule_brief,
    candidate_patterns,
    compare_dimension,
    compute_feasibility,
    detect_experiment_conflicts,
    parse_seg_key,
    same_country_check,
    segment_stats,
)
from ..services.ml_engine import compute_segment_drivers
from ..services.runtime_cache import get_parsed_dataset, get_scored_dataset
from .dataset_router import serialize_snapshot

router = APIRouter(prefix="/api/analytics", tags=["analytics"])

DIM_OPTIONS = [
    {"key": "channel", "label": "Sales channel"},
    {"key": "mobile×bag", "label": "Mobile vs web · same baggage choice"},
    {"key": "mobile×seat", "label": "Mobile vs web · same seat choice"},
    {"key": "mobile×meal", "label": "Mobile vs web · same meal choice"},
    {"key": "bag", "label": "Extra baggage"},
    {"key": "seat", "label": "Preferred seat"},
    {"key": "meal", "label": "In-flight meals"},
    {"key": "trip", "label": "Trip type"},
    {"key": "party", "label": "Party size"},
    {"key": "lead", "label": "Days before departure"},
    {"key": "stay", "label": "Length of stay"},
    {"key": "dur", "label": "Flight duration"},
    {"key": "day", "label": "Departure day"},
    {"key": "hour", "label": "Departure time"},
    {"key": "market", "label": "Booking market"},
    {"key": "route", "label": "Route"},
]


def _resolve_snap_and_model(
    db: Session,
    ctx: WorkspaceContext,
    dataset_id: Optional[int] = None,
) -> tuple[Optional[DatasetSnapshot], Optional[TrainedModel]]:
    ws = ctx.workspace
    ds_id = dataset_id or ws.active_dataset_id
    snap = None
    if ds_id:
        snap = db.query(DatasetSnapshot).filter(DatasetSnapshot.id == ds_id, DatasetSnapshot.workspace_id == ws.id).first()
    if not snap:
        snap = db.query(DatasetSnapshot).filter(DatasetSnapshot.workspace_id == ws.id).order_by(DatasetSnapshot.id.desc()).first()

    model_row = None
    if ws.active_model_id:
        model_row = db.query(TrainedModel).filter(TrainedModel.id == ws.active_model_id, TrainedModel.workspace_id == ws.id).first()
    if not model_row:
        model_row = db.query(TrainedModel).filter(TrainedModel.workspace_id == ws.id).order_by(TrainedModel.id.desc()).first()
    return snap, model_row


@router.get("/overview")
def get_weekly_overview(
    dataset_id: Optional[int] = None,
    pattern_key: Optional[str] = None,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    ws = ctx.workspace
    snap, model_row = _resolve_snap_and_model(db, ctx, dataset_id)
    if not snap:
        return {
            "has_dataset": False,
            "pipeline": [
                {"step": 1, "title": "Data check", "value": "Waiting", "detail": "No export uploaded yet", "state": "wait"},
                {"step": 2, "title": "Group comparison", "value": "—", "detail": "Runs after data check", "state": "wait"},
                {"step": 3, "title": "Model ranking", "value": "—", "detail": "Random forest + attribution", "state": "wait"},
                {"step": 4, "title": "Experiment draft", "value": "—", "detail": "Runs on clear pattern", "state": "wait"},
                {"step": 5, "title": "Manager approval", "value": "Waiting", "detail": "Required before any change", "state": "wait"},
            ],
        }

    ds = get_parsed_dataset(snap)
    snap_info = serialize_snapshot(snap, ws.active_dataset_id)

    if ds.get("blocked"):
        return {
            "has_dataset": True,
            "blocked": True,
            "dataset": snap_info,
            "pipeline": [
                {"step": 1, "title": "Data check", "value": "Blocked", "detail": "See Step 1 · Data check", "state": "block"},
                {"step": 2, "title": "Group comparison", "value": "—", "detail": "Runs after the check", "state": "wait"},
                {"step": 3, "title": "Model ranking", "value": "—", "detail": "Random forest + attribution", "state": "wait"},
                {"step": 4, "title": "Experiment draft", "value": "—", "detail": "Blocked", "state": "wait"},
                {"step": 5, "title": "Manager approval", "value": "Waiting", "detail": "Required before any change", "state": "wait"},
            ],
            "candidates": [],
            "total_clear_gaps": 0,
        }

    _forest, scored = get_scored_dataset(snap, model_row)
    cands = candidate_patterns(ds, ws.avg_booking_value, ws.gross_margin_pct, include_indices=False)

    pick = None
    if pattern_key:
        pick_seg = segment_stats(ds, parse_seg_key(pattern_key), ws.avg_booking_value, ws.gross_margin_pct, include_indices=True)
        if pick_seg["n"] > 0:
            pick = pick_seg
    if not pick:
        default_cand = next((c for c in cands if c["lever"] == "checkout"), cands[0] if cands else None)
        if default_cand:
            pick = segment_stats(ds, default_cand["filters"], ws.avg_booking_value, ws.gross_margin_pct, include_indices=True)

    exps = db.query(Experiment).filter(Experiment.workspace_id == ws.id).order_by(Experiment.id.desc()).all()
    exp_dicts = [
        {
            "id": e.id,
            "exp_code": e.exp_code,
            "pattern_key": e.pattern_key,
            "pattern_label": e.pattern_label,
            "change_to_test": e.change_to_test,
            "status": e.status,
            "is_demo": e.is_demo,
        }
        for e in exps
    ]

    model_check = compute_segment_drivers(scored, pick) if (scored is not None and pick is not None) else None
    country_check = same_country_check(ds, pick) if pick is not None else None
    brief = build_rule_brief(ds, pick) if pick is not None else None
    conflicts = detect_experiment_conflicts(pick["key"], exp_dicts) if pick is not None else []

    if pick and "idx" in pick:
        pick = {k: v for k, v in pick.items() if k != "idx"}

    warn_cnt = sum(1 for c in ds["checks"] if c["level"] == "warning")
    approved_non_demo = any(
        (not e["is_demo"]) and e["pattern_key"] == (pick["key"] if pick else "") and e["status"] in ("Planned", "Running", "Rolled Out")
        for e in exp_dicts
    )

    pipeline = [
        {
            "step": 1,
            "title": "Data check",
            "value": f"Usable · {warn_cnt} warning{'s' if warn_cnt > 1 else ''}" if warn_cnt else "Passed",
            "detail": f"{ds['usable_rows']:,} attempts used",
            "state": "done",
        },
        {
            "step": 2,
            "title": "Group comparison",
            "value": f"{len(cands)} clear gaps",
            "detail": f"groups of {ds['min_n']:,}+ attempts, p < 0.01",
            "state": "done",
        },
        {
            "step": 3,
            "title": "Model ranking",
            "value": "Scored" if scored is not None else "Model missing",
            "detail": f"{ds['usable_rows']:,} attempts ranked" if scored is not None else "Train or upload on Model tab",
            "state": "done" if scored is not None else "wait",
        },
        {
            "step": 4,
            "title": "Experiment draft",
            "value": "Rule-based draft" if brief else "No clear gap",
            "detail": "Ask the AI agent to refine",
            "state": "done" if brief else "wait",
        },
        {
            "step": 5,
            "title": "Manager approval",
            "value": "Approved" if approved_non_demo else "Waiting",
            "detail": "Logged in Test Lab" if approved_non_demo else "Required before any change",
            "state": "done" if approved_non_demo else "wait",
        },
    ]

    return {
        "has_dataset": True,
        "blocked": False,
        "dataset": snap_info,
        "cross_device_stats": ds.get("cross_device_stats"),
        "currency": ws.currency,
        "avg_booking_value": ds.get("avg_order_value") or ws.avg_booking_value,
        "gross_margin_pct": ws.gross_margin_pct,
        "pipeline": pipeline,
        "total_clear_gaps": len(cands),
        "candidates": cands[:8],
        "selected_pattern": pick,
        "model_check": model_check,
        "same_country_check": country_check,
        "brief": brief,
        "conflicts": conflicts,
    }


@router.get("/dimensions")
def get_dimension_options():
    return DIM_OPTIONS


@router.get("/compare-dimension")
def api_compare_dimension(
    dimension: str = Query("channel"),
    dataset_id: Optional[int] = None,
    limit: int = Query(30, ge=0, le=200),
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    valid_keys = {d["key"] for d in DIM_OPTIONS}
    if dimension not in valid_keys:
        raise HTTPException(status_code=400, detail=f"Invalid dimension '{dimension}'.")

    snap, _ = _resolve_snap_and_model(db, ctx, dataset_id)
    if not snap:
        raise HTTPException(status_code=404, detail="No dataset loaded.")
    ds = get_parsed_dataset(snap)
    if ds.get("blocked"):
        raise HTTPException(status_code=400, detail="Dataset did not pass C1 data check.")

    use_lim = limit if dimension in ("route", "market") else 0
    comp = compare_dimension(
        ds,
        dimension,
        limit=use_lim,
        avg_booking_value=ctx.workspace.avg_booking_value,
        gross_margin_pct=ctx.workspace.gross_margin_pct,
    )
    return {
        "overall_rate": ds["rate"],
        "usable_rows": ds["usable_rows"],
        "min_n": ds["min_n"],
        "currency": ctx.workspace.currency,
        **comp,
    }


@router.post("/custom-segment")
def query_custom_segment(
    filters: dict[str, Any],
    dataset_id: Optional[int] = None,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    snap, model_row = _resolve_snap_and_model(db, ctx, dataset_id)
    if not snap:
        raise HTTPException(status_code=404, detail="No dataset loaded.")
    ds = get_parsed_dataset(snap)
    if ds.get("blocked"):
        raise HTTPException(status_code=400, detail="Dataset blocked.")

    seg = segment_stats(ds, filters, ctx.workspace.avg_booking_value, ctx.workspace.gross_margin_pct, include_indices=True)
    _, scored = get_scored_dataset(snap, model_row)
    drivers = compute_segment_drivers(scored, seg) if (scored is not None and seg["n"] > 0) else None
    country = same_country_check(ds, seg) if seg["n"] > 0 else None
    lifts = [compute_feasibility(seg["rate"], seg["n"], ds["weeks"], l) for l in LIFTS] if seg["n"] > 0 else []
    seg.pop("idx", None)
    return {"segment": seg, "model_check": drivers, "same_country_check": country, "lift_table": lifts}
