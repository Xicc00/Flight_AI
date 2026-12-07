"""Booking chance for every attempt, the reasons behind it, what-if changes, and scoring new files."""

from __future__ import annotations

import csv
import io
from pathlib import Path
from typing import Any, Optional

import numpy as np
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from ..auth import WorkspaceContext, get_workspace_context
from ..config import settings
from ..database import get_db
from ..models import DatasetSnapshot, TrainedModel
from ..services import actions, predict
from ..services.analytics_engine import parse_and_validate_dataset
from ..services.pilot_metrics import ranking_quality
from ..services.runtime_cache import get_parsed_dataset, get_prediction_context

router = APIRouter(prefix="/api/predict", tags=["predict"])

SAMPLE_OPEN_FILE = Path(__file__).resolve().parent.parent.parent / "data" / "sample_open_attempts.csv"


def load_prediction(db: Session, ctx: WorkspaceContext) -> dict[str, Any]:
    """Active dataset + model + calibrated chances, or a 400 with a readable reason."""
    ws = ctx.workspace
    snap = db.query(DatasetSnapshot).filter(DatasetSnapshot.id == ws.active_dataset_id, DatasetSnapshot.workspace_id == ws.id).first()
    if not snap:
        raise HTTPException(status_code=400, detail="Load a booking dataset first.")
    model_row = None
    if ws.active_model_id:
        model_row = db.query(TrainedModel).filter(TrainedModel.id == ws.active_model_id, TrainedModel.workspace_id == ws.id).first()
    if not model_row:
        raise HTTPException(status_code=400, detail="Activate a booking-chance model first (Model studio).")
    ds = get_parsed_dataset(snap)
    if ds.get("blocked"):
        raise HTTPException(status_code=400, detail="The active dataset failed the data check. Fix or replace it on the Data check page.")
    forest, pctx = get_prediction_context(snap, model_row)
    if forest is None:
        raise HTTPException(status_code=400, detail="The active model could not score this dataset.")
    if pctx is None:
        raise HTTPException(status_code=400, detail="The dataset needs both booked and not-booked attempts to calibrate booking chances.")
    return {"snap": snap, "model": model_row, "ds": ds, "forest": forest, "ctx": pctx, "in_sample": model_row.dataset_id == snap.id}


def _model_info(m: TrainedModel) -> dict[str, Any]:
    return {
        "id": m.id,
        "name": m.name,
        "version_tag": m.version_tag,
        "holdout_auc": m.roc_auc,
        "holdout_top20_rate": m.top20_booking_rate,
        "holdout_base_rate": m.test_base_rate,
        "holdout_rows": m.test_rows,
    }


@router.get("/overview")
def overview(ctx: WorkspaceContext = Depends(get_workspace_context), db: Session = Depends(get_db)):
    L = load_prediction(db, ctx)
    pc = L["ctx"]
    p, y = pc["p"], pc["y"]
    abandoned = p[y == 0]
    hist = np.histogram(abandoned, bins=np.linspace(0, 1, 21))[0].tolist()
    quality = pc.setdefault("_quality", ranking_quality([float(x) for x in pc["scored"]["scores"]], [int(v) for v in y]))
    return {
        "model": _model_info(L["model"]),
        "dataset": {"id": L["snap"].id, "name": L["snap"].name, "period_label": L["snap"].period_label, "rows": len(pc["records"])},
        "in_sample": L["in_sample"],
        "typical_chance": round(pc["cal"]["ref_p"], 4),
        "base_rate": round(pc["cal"]["base_rate"], 4),
        "current_quality": quality,
        "calibration": predict.reliability(p, y),
        "gains": predict.gains_curve(pc["scored"]["scores"], y),
        "abandoned": {"attempts": int(len(abandoned)), "histogram": hist, "mean_chance": round(float(abandoned.mean()), 4) if len(abandoned) else None},
        "effects": pc.setdefault("_effects", predict.global_effects(pc)),
    }


@router.get("/examples")
def examples(ctx: WorkspaceContext = Depends(get_workspace_context), db: Session = Depends(get_db)):
    """A few attempts worth looking at: likely buyers who left, borderline ones, unlikely ones, and a booking."""
    pc = load_prediction(db, ctx)["ctx"]
    p, y = pc["p"], pc["y"]
    ab = np.where(y == 0)[0]
    out = []
    if len(ab):
        order = ab[np.argsort(-p[ab], kind="stable")]
        picks = [("likely_buyer_left", order[0]), ("borderline", order[len(order) // 10]), ("unlikely", order[len(order) // 2])]
        out += [{"kind": k, "idx": int(i), "chance": round(float(p[i]), 4), "booked": 0} for k, i in picks]
    bk = np.where(y == 1)[0]
    if len(bk):
        i = bk[np.argsort(-p[bk], kind="stable")][len(bk) // 2]
        out.append({"kind": "booked", "idx": int(i), "chance": round(float(p[i]), 4), "booked": 1})
    return out


def _actions_for(db: Session, ctx: WorkspaceContext, L: dict[str, Any], chance: float) -> dict[str, Any]:
    econ = actions.load_economics(ctx.workspace.action_settings_json)
    values = actions.booking_values(L["ds"], ctx.workspace.avg_booking_value, ctx.workspace.gross_margin_pct)
    return {"options": actions.action_gains_for(chance, econ, values), "values": values}


@router.get("/attempt/{idx}")
def attempt(idx: int, ctx: WorkspaceContext = Depends(get_workspace_context), db: Session = Depends(get_db)):
    L = load_prediction(db, ctx)
    pc = L["ctx"]
    if not 0 <= idx < len(pc["records"]):
        raise HTTPException(status_code=404, detail=f"Attempt #{idx} is not in this dataset (0–{len(pc['records']) - 1}).")
    out = predict.explain_attempt(pc, idx)
    out["similar"] = predict.similar_outcome(pc, out["chance"])
    out["actions"] = _actions_for(db, ctx, L, out["chance"])
    out["in_sample"] = L["in_sample"]
    return out


@router.post("/what-if")
def what_if(body: dict, ctx: WorkspaceContext = Depends(get_workspace_context), db: Session = Depends(get_db)):
    L = load_prediction(db, ctx)
    try:
        rec = predict.attempt_from_input(body.get("attempt") or body)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    scored = predict.score_new_records([rec], L["forest"], L["ctx"])
    row = scored["rows"][0]
    out = {
        "attempt": predict.public_record(rec),
        "chance": round(row["chance"], 4),
        "typical_chance": round(scored["typical_chance"], 4),
        "reasons": row["reasons"],
        "percentile": round(float((L["ctx"]["p"] < row["chance"]).mean()), 4),
        "actions": _actions_for(db, ctx, L, row["chance"]),
    }
    base_idx = body.get("base_idx")
    if isinstance(base_idx, int) and 0 <= base_idx < len(L["ctx"]["records"]):
        out["base_chance"] = round(float(L["ctx"]["p"][base_idx]), 4)
    return out


def _with_outcome_column(raw: bytes) -> tuple[bytes, bool]:
    """Files of open attempts have no booking_complete column; add one so the checker accepts them."""
    text = raw.decode("utf-8-sig", errors="replace")
    rows = list(csv.reader(io.StringIO(text)))
    if not rows:
        raise HTTPException(status_code=400, detail="The file is empty.")
    header = [h.strip().lower() for h in rows[0]]
    if "booking_complete" in header:
        return raw, True
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(rows[0] + ["booking_complete"])
    for r in rows[1:]:
        if any(c.strip() for c in r):
            w.writerow(r + ["0"])
    return buf.getvalue().encode("utf-8"), False


@router.get("/sample-open-attempts.csv")
def sample_file(ctx: WorkspaceContext = Depends(get_workspace_context)):
    if not SAMPLE_OPEN_FILE.exists():
        raise HTTPException(status_code=404, detail="Sample file missing.")
    return FileResponse(str(SAMPLE_OPEN_FILE), media_type="text/csv", filename="sample_open_attempts.csv")


@router.post("/score-file")
async def score_file(
    file: Optional[UploadFile] = File(None),
    sample: bool = False,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    """Scores a CSV of booking attempts that are still open (no outcome yet) and plans their follow-up."""
    L = load_prediction(db, ctx)
    if sample:
        raw = SAMPLE_OPEN_FILE.read_bytes()
        name = SAMPLE_OPEN_FILE.name
    else:
        if file is None:
            raise HTTPException(status_code=400, detail="Choose a CSV file.")
        raw = await file.read(settings.MAX_UPLOAD_MB * 1024 * 1024 + 1)
        if len(raw) > settings.MAX_UPLOAD_MB * 1024 * 1024:
            raise HTTPException(status_code=413, detail=f"The file is larger than {settings.MAX_UPLOAD_MB} MB.")
        name = file.filename or "upload.csv"
    raw2, has_outcome = _with_outcome_column(raw)
    parsed = parse_and_validate_dataset(raw2, min_n=30, weeks=1.0, use_value_normalizer=True)
    if parsed.get("blocked") or not parsed.get("records"):
        errors = [c for c in parsed.get("checks", []) if c.get("level") == "error"]
        raise HTTPException(status_code=400, detail=(errors[0]["detail"] if errors else "No usable rows in this file."))
    records = parsed["records"]
    scored = predict.score_new_records(records, L["forest"], L["ctx"])
    p = scored["p"]
    econ = actions.load_economics(ctx.workspace.action_settings_json)
    values = actions.booking_values(parsed, ctx.workspace.avg_booking_value, ctx.workspace.gross_margin_pct)
    y = np.asarray([r["y"] for r in records])
    candidates = np.where(y == 0)[0] if has_outcome else np.arange(len(records))
    plan = actions.build_plan(p, candidates, econ, values, days=1.0)
    rows = []
    for r in actions.plan_rows(plan, candidates, 0, 2000):
        i = r["idx"]
        rows.append(dict(r, attempt=predict.public_record(records[i]), reasons=scored["rows"][i]["reasons"][:3]))
    quality = ranking_quality([float(x) for x in p], [int(v) for v in y]) if has_outcome else None
    return {
        "file": name,
        "total_rows": parsed["total_rows"],
        "usable_rows": len(records),
        "has_outcome": has_outcome,
        "quality": quality,
        "typical_chance": round(scored["typical_chance"], 4),
        "mean_chance": round(float(p.mean()), 4),
        "plan": actions.public_plan(plan),
        "rows": rows,
        "values": values,
        "warnings": [c for c in parsed.get("checks", []) if c.get("level") == "warning"],
    }
