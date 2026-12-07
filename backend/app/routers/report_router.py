"""Weekly one-page reports: view the current one, save it, and open saved ones.

The scheduled job (services/jobs.py) saves one report per workspace every week; members can also
save one on demand. A saved report keeps the numbers of that week, so it can be shown later even
after new data is uploaded.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import HTMLResponse
from sqlalchemy.orm import Session

from ..auth import WorkspaceContext, get_workspace_context, log_audit
from ..database import get_db
from ..models import AgentRun, DatasetSnapshot, TrainedModel, WeeklyReport, Workspace
from ..services.analytics_engine import (
    build_rule_brief,
    candidate_patterns,
    parse_seg_key,
    same_country_check,
    segment_stats,
)
from ..services.ml_engine import compute_segment_drivers
from ..services.pilot_metrics import iso_week
from ..services.report import build_report_payload, render_report_html
from ..services.runtime_cache import get_parsed_dataset, get_scored_dataset
from .dataset_router import serialize_snapshot

router = APIRouter(prefix="/api/reports", tags=["reports"])


def _aware(d: Optional[datetime]) -> Optional[datetime]:
    if d is None:
        return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def _latest_run_this_week(db: Session, ws_id: int, dataset_id: int, now: datetime) -> Optional[AgentRun]:
    week_start = (now - timedelta(days=now.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
    runs = (
        db.query(AgentRun)
        .filter(AgentRun.workspace_id == ws_id, AgentRun.dataset_id == dataset_id)
        .order_by(AgentRun.id.desc())
        .limit(20)
        .all()
    )
    for r in runs:
        created = _aware(r.created_at)
        if created is not None and created >= week_start:
            return r
    return None


def build_current_report_payload(
    db: Session, ws: Workspace, created_by: str, now: Optional[datetime] = None, pattern_key: Optional[str] = None
) -> Optional[dict[str, Any]]:
    """The report for the workspace's active dataset.

    Uses this week's latest agent draft if there is one (and it is about `pattern_key`, when given);
    otherwise a rule-based draft for `pattern_key` or for the default checkout pattern.
    """
    now = now or datetime.now(timezone.utc)
    snap = db.query(DatasetSnapshot).filter(DatasetSnapshot.id == ws.active_dataset_id, DatasetSnapshot.workspace_id == ws.id).first()
    if not snap:
        return None
    model_row = None
    if ws.active_model_id:
        model_row = db.query(TrainedModel).filter(TrainedModel.id == ws.active_model_id, TrainedModel.workspace_id == ws.id).first()

    ds = get_parsed_dataset(snap)
    snap_info = serialize_snapshot(snap, ws.active_dataset_id)
    model_info = None
    if model_row:
        model_info = {
            "name": model_row.name,
            "version_tag": model_row.version_tag,
            "roc_auc": model_row.roc_auc,
            "top20_booking_rate": model_row.top20_booking_rate,
            "test_base_rate": model_row.test_base_rate,
        }
    if ds.get("blocked"):
        return build_report_payload(
            workspace_name=ws.name, snap_info=snap_info, ds=ds, seg=None, brief=None, candidates=[],
            model_info=model_info, model_check=None, country_check=None, created_by=created_by, now=now,
        )

    _forest, scored = get_scored_dataset(snap, model_row)
    cands = candidate_patterns(ds, ws.avg_booking_value, ws.gross_margin_pct, include_indices=False)

    brief: Optional[dict[str, Any]] = None
    run = _latest_run_this_week(db, ws.id, snap.id, now)
    if run and run.brief_json:
        try:
            brief = json.loads(run.brief_json) or None
        except ValueError:
            brief = None
    if brief and pattern_key and brief.get("pattern_key") != pattern_key:
        brief = None

    seg = None
    if brief and brief.get("pattern_key"):
        seg = segment_stats(ds, parse_seg_key(brief["pattern_key"]), ws.avg_booking_value, ws.gross_margin_pct, include_indices=True)
        if seg["n"] == 0:
            seg, brief = None, None
    wanted = parse_seg_key(pattern_key) if pattern_key else {}
    if seg is None and wanted:
        seg = segment_stats(ds, wanted, ws.avg_booking_value, ws.gross_margin_pct, include_indices=True)
        if seg["n"] == 0:
            seg = None
    if seg is None:
        pick = next((c for c in cands if c["lever"] == "checkout"), cands[0] if cands else None)
        if pick:
            seg = segment_stats(ds, pick["filters"], ws.avg_booking_value, ws.gross_margin_pct, include_indices=True)
    if seg is not None and brief is None:
        brief = build_rule_brief(ds, seg)

    model_check = compute_segment_drivers(scored, seg) if (scored is not None and seg is not None) else None
    country_check = same_country_check(ds, seg) if seg is not None else None
    seg_out = {k: v for k, v in seg.items() if k != "idx"} if seg is not None else None
    return build_report_payload(
        workspace_name=ws.name, snap_info=snap_info, ds=ds, seg=seg_out, brief=brief, candidates=cands,
        model_info=model_info, model_check=model_check, country_check=country_check, created_by=created_by, now=now,
    )


def save_report(db: Session, ws: Workspace, payload: dict[str, Any], created_by: str) -> WeeklyReport:
    pattern = payload.get("pattern") or {}
    rep = WeeklyReport(
        workspace_id=ws.id,
        dataset_id=ws.active_dataset_id,
        week_label=payload.get("week", ""),
        title=f"{payload.get('week', '')} · {pattern.get('label', 'No clear gap')}",
        source=payload.get("source", "rules"),
        created_by_name=created_by,
        report_json=json.dumps(payload, default=str),
    )
    db.add(rep)
    db.flush()
    return rep


def _serialize(r: WeeklyReport) -> dict[str, Any]:
    return {
        "id": r.id,
        "week_label": r.week_label,
        "title": r.title,
        "source": r.source,
        "created_by_name": r.created_by_name,
        "created_at": r.created_at.isoformat() if r.created_at else None,
    }


@router.get("")
def list_reports(ctx: WorkspaceContext = Depends(get_workspace_context), db: Session = Depends(get_db)):
    rows = (
        db.query(WeeklyReport)
        .filter(WeeklyReport.workspace_id == ctx.workspace.id)
        .order_by(WeeklyReport.id.desc())
        .limit(52)
        .all()
    )
    return [_serialize(r) for r in rows]


@router.post("")
def save_current_report(ctx: WorkspaceContext = Depends(get_workspace_context), db: Session = Depends(get_db)):
    who = f"{ctx.user.full_name} ({ctx.role})"
    payload = build_current_report_payload(db, ctx.workspace, who)
    if payload is None:
        raise HTTPException(status_code=400, detail="Load a booking dataset first.")
    rep = save_report(db, ctx.workspace, payload, who)
    log_audit(
        db,
        workspace_id=ctx.workspace.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.role,
        action="WEEKLY_REPORT_SAVED",
        entity_type="report",
        entity_ref=rep.week_label,
        detail=rep.title,
    )
    db.commit()
    return _serialize(rep)


@router.get("/current.html", response_class=HTMLResponse)
def current_report_html(
    pattern_key: Optional[str] = None,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    payload = build_current_report_payload(db, ctx.workspace, f"{ctx.user.full_name} ({ctx.role})", pattern_key=pattern_key)
    if payload is None:
        raise HTTPException(status_code=400, detail="Load a booking dataset first.")
    return HTMLResponse(render_report_html(payload))


@router.get("/{report_id}.html", response_class=HTMLResponse)
def saved_report_html(report_id: int, ctx: WorkspaceContext = Depends(get_workspace_context), db: Session = Depends(get_db)):
    rep = db.query(WeeklyReport).filter(WeeklyReport.id == report_id, WeeklyReport.workspace_id == ctx.workspace.id).first()
    if not rep:
        raise HTTPException(status_code=404, detail="Report not found.")
    try:
        payload = json.loads(rep.report_json or "{}")
    except ValueError:
        raise HTTPException(status_code=500, detail="This report could not be read.")
    return HTMLResponse(render_report_html(payload))


def weekly_report_week(now: Optional[datetime] = None) -> str:
    return iso_week(now or datetime.now(timezone.utc))
