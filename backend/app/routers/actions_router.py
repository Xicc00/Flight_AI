"""Win-back plan (who to follow up, how, and what it earns), the AI briefing, and campaigns that
measure the real effect against a random hold-out group."""

from __future__ import annotations

import csv
import io
import json
from datetime import datetime, timezone
from typing import Any, Optional

import numpy as np
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..auth import WorkspaceContext, get_workspace_context, log_audit, require_admin, require_approver
from ..database import get_db
from ..models import AgentRun, Campaign
from ..services import actions, predict
from ..services.llm_gateway import run_recovery_agent
from .predict_router import load_prediction

router = APIRouter(prefix="/api/actions", tags=["actions"])


# --- settings ----------------------------------------------------------------------------------

class EconomicsUpdate(BaseModel):
    actions: Optional[dict[str, dict[str, Optional[float]]]] = None
    call_capacity: Optional[int] = None
    holdout_pct: Optional[float] = None


@router.get("/settings")
def get_settings(ctx: WorkspaceContext = Depends(get_workspace_context)):
    return {"economics": actions.load_economics(ctx.workspace.action_settings_json), "can_edit": ctx.is_admin}


@router.patch("/settings")
def update_settings(req: EconomicsUpdate, ctx: WorkspaceContext = Depends(get_workspace_context), db: Session = Depends(get_db)):
    require_admin(ctx, "change follow-up costs and win-back rates")
    current = actions.load_economics(ctx.workspace.action_settings_json)
    try:
        econ = actions.validate_economics(req.model_dump(exclude_none=True), current)
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    ctx.workspace.action_settings_json = json.dumps(econ)
    log_audit(
        db,
        workspace_id=ctx.workspace.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.role,
        action="FOLLOWUP_SETTINGS_UPDATED",
        entity_type="workspace",
        entity_ref=ctx.workspace.slug,
        detail="Follow-up economics changed: " + ", ".join(f"{a}: cost {v['cost']}, rate {v['effectiveness']}, incentive {v['incentive']}" for a, v in econ["actions"].items()),
    )
    db.commit()
    return {"economics": econ, "can_edit": True}


# --- plan --------------------------------------------------------------------------------------

def _plan_context(db: Session, ctx: WorkspaceContext, max_contacts: Optional[int] = None) -> dict[str, Any]:
    L = load_prediction(db, ctx)
    pc = L["ctx"]
    econ = actions.load_economics(ctx.workspace.action_settings_json)
    values = actions.booking_values(L["ds"], ctx.workspace.avg_booking_value, ctx.workspace.gross_margin_pct)
    candidates = np.where(pc["y"] == 0)[0]
    days = float(L["ds"].get("weeks") or 4.0) * 7.0
    plan = actions.build_plan(pc["p"], candidates, econ, values, days=days, max_contacts=max_contacts)
    return {"L": L, "pc": pc, "econ": econ, "values": values, "candidates": candidates, "plan": plan}


def _row_out(pc: dict[str, Any], r: dict[str, Any]) -> dict[str, Any]:
    return dict(r, attempt=predict.public_record(pc["records"][r["idx"]]), reasons=predict.top_reasons(pc, r["idx"], 3))


@router.get("/plan")
def get_plan(
    action: Optional[str] = None,
    start: int = 0,
    limit: int = 50,
    max_contacts: Optional[int] = None,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    P = _plan_context(db, ctx, max_contacts=max_contacts if max_contacts and max_contacts > 0 else None)
    limit = max(1, min(200, limit))
    rows = actions.plan_rows(P["plan"], P["candidates"], max(0, start), limit, action)
    total = P["plan"]["contacts"] if action not in actions.ACTION_KEYS else P["plan"]["by_action"][action]["contacts"]
    return {
        "summary": actions.public_plan(P["plan"]),
        "economics": P["econ"],
        "values": P["values"],
        "typical_chance": round(P["pc"]["cal"]["ref_p"], 4),
        "in_sample": P["L"]["in_sample"],
        "dataset": {"name": P["L"]["snap"].name, "period_label": P["L"]["snap"].period_label, "simulated": bool(P["L"]["ds"].get("simulated"))},
        "model": {"name": P["L"]["model"].name, "version_tag": P["L"]["model"].version_tag, "holdout_auc": P["L"]["model"].roc_auc},
        "rows": [_row_out(P["pc"], r) for r in rows],
        "total_rows": total,
        "start": start,
    }


def group_profiles(P: dict[str, Any], sample: int = 400) -> dict[str, Any]:
    """Who is in each action group and which factors raise their booking chance most (for the AI briefing)."""
    pc, plan = P["pc"], P["plan"]
    out = {}
    for j, a in enumerate(actions.ACTION_KEYS):
        rows = actions.plan_rows(plan, P["candidates"], 0, sample, a)
        if not rows:
            out[a] = {"attempts": 0}
            continue
        idx = [r["idx"] for r in rows]
        recs = [pc["records"][i] for i in idx]
        eff: dict[str, float] = {}
        for i in idx:
            for rr in predict.top_reasons(pc, i, 13):
                eff[rr["factor"]] = eff.get(rr["factor"], 0.0) + rr["effect"]
        top_pos = sorted(((k, v / len(idx)) for k, v in eff.items() if v > 0), key=lambda x: -x[1])[:4]

        def share(key: str, val: Any) -> float:
            return round(sum(1 for r in recs if r[key] == val) / len(recs), 3)

        def common(key: str) -> list[str]:
            from collections import Counter

            return [k for k, _ in Counter(r[key] for r in recs).most_common(3)]

        out[a] = {
            "action": a,
            "label": P["econ"]["actions"][a]["label"],
            "attempts": plan["by_action"][a]["contacts"],
            "avg_chance": plan["by_action"][a]["avg_chance"],
            "profile_of_top": len(idx),
            "factors_raising_chance": [{"factor": k, "label": predict.REASON_LABELS[k], "avg_effect_pts": round(v * 100, 1)} for k, v in top_pos],
            "share_mobile": share("channel", "Mobile"),
            "share_extra_baggage": share("bag", 1),
            "share_preferred_seat": share("seat", 1),
            "share_meals": share("meal", 1),
            "common_routes": common("route"),
            "common_markets": common("market"),
            "median_days_before_departure": float(np.median([r["lead"] for r in recs])),
        }
    return out


class AgentRequest(BaseModel):
    language: str = "en"


@router.post("/agent")
async def run_agent(req: AgentRequest, ctx: WorkspaceContext = Depends(get_workspace_context), db: Session = Depends(get_db)):
    """AI briefing of the plan and draft follow-up messages (rule-based without an LLM key)."""
    P = _plan_context(db, ctx)
    profiles = group_profiles(P)
    lang = "zh" if req.language == "zh" else "en"
    finished = (
        db.query(Campaign)
        .filter(Campaign.workspace_id == ctx.workspace.id, Campaign.results_json.isnot(None))
        .order_by(Campaign.id.desc())
        .limit(3)
        .all()
    )
    past = []
    for c in finished:
        s = serialize_campaign(c)
        past.append({"code": c.code, "example": bool(c.is_demo), "measured": s.get("measured")})
    summary = actions.public_plan(P["plan"])
    summary.pop("profit_curve", None)
    summary["assumptions"] = P["econ"]
    summary["booking_value"] = P["values"]
    group_factors = {a: [f["factor"] for f in (profiles[a].get("factors_raising_chance") or [])] for a in actions.ACTION_KEYS}
    result = await run_recovery_agent(
        ctx.workspace,
        summary,
        profiles,
        past,
        actions.rule_briefing(P["plan"], P["econ"], P["values"], lang),
        actions.rule_messages(lang, group_factors),
        language=lang,
        usage_key=f"user:{ctx.user.id}",
    )
    run = AgentRun(
        workspace_id=ctx.workspace.id,
        dataset_id=P["L"]["snap"].id,
        user_name=f"{ctx.user.full_name} ({ctx.role})",
        mode=result["mode"],
        provider=str(result["provider"]),
        model=str(result["model"]),
        pattern_key="win-back",
        pattern_label="Win-back plan",
        change_to_test="",
        tools_used_json=json.dumps(result["tools_used"]),
        brief_json=json.dumps({"briefing": result["briefing"], "messages": result["messages"], "risks": result["risks"]}, ensure_ascii=False),
        llm_error=result.get("llm_error"),
    )
    db.add(run)
    db.flush()
    log_audit(
        db,
        workspace_id=ctx.workspace.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.role,
        action="WINBACK_PLAN_DRAFTED",
        entity_type="plan",
        entity_ref=f"run {run.id}",
        detail=f"Mode={result['mode']} ({result['provider']}/{result['model']}), tools={','.join(result['tools_used'])}.",
    )
    db.commit()
    result["run_id"] = run.id
    result["profiles"] = profiles
    return result


# --- campaigns ---------------------------------------------------------------------------------

def _next_code(db: Session, ws_id: int) -> str:
    highest = 0
    for (code,) in db.query(Campaign.code).filter(Campaign.workspace_id == ws_id).all():
        try:
            highest = max(highest, int(str(code).split("-")[-1]))
        except ValueError:
            continue
    return f"CMP-{highest + 1:03d}"


def serialize_campaign(c: Campaign, with_rows: bool = False) -> dict[str, Any]:
    econ = json.loads(c.economics_json or "{}") or actions.load_economics(None)
    values = json.loads(c.values_json or "{}") or {"booking_value": 420.0, "margin_pct": 12.0, "margin_value": 50.4, "source": "assumption"}
    summary = json.loads(c.summary_json or "{}")
    results = json.loads(c.results_json) if c.results_json else None
    out = {
        "id": c.id,
        "code": c.code,
        "name": c.name,
        "status": c.status,
        "is_demo": bool(c.is_demo),
        "holdout_pct": c.holdout_pct,
        "summary": summary,
        "economics": econ,
        "values": values,
        "results": results,
        "measured": actions.campaign_results(summary, results, econ, values) if results else None,
        "note": c.note,
        "created_by_name": c.created_by_name,
        "approved_by_name": c.approved_by_name,
        "agent_run_id": c.agent_run_id,
        "created_at": c.created_at.isoformat() if c.created_at else None,
        "finished_at": c.finished_at.isoformat() if c.finished_at else None,
        "has_list": c.rows_json not in (None, "", "[]"),
    }
    if with_rows:
        out["rows"] = json.loads(c.rows_json or "[]")
    return out


class CampaignCreate(BaseModel):
    name: str = ""
    action: Optional[str] = None  # only this action's attempts
    max_contacts: Optional[int] = None
    agent_run_id: Optional[int] = None
    messages: Optional[dict[str, dict[str, str]]] = None
    language: str = "en"
    approve_immediately: bool = False


@router.get("/campaigns")
def list_campaigns(ctx: WorkspaceContext = Depends(get_workspace_context), db: Session = Depends(get_db)):
    rows = db.query(Campaign).filter(Campaign.workspace_id == ctx.workspace.id).order_by(Campaign.id.desc()).all()
    return [serialize_campaign(c) for c in rows]


@router.post("/campaigns")
def create_campaign(req: CampaignCreate, ctx: WorkspaceContext = Depends(get_workspace_context), db: Session = Depends(get_db)):
    if req.approve_immediately:
        require_approver(ctx, "start a campaign without approval")
    if req.action is not None and req.action not in actions.ACTION_KEYS:
        raise HTTPException(status_code=400, detail=f"action must be one of {actions.ACTION_KEYS}.")
    P = _plan_context(db, ctx, max_contacts=req.max_contacts if req.max_contacts and req.max_contacts > 0 else None)
    plan, cands = P["plan"], P["candidates"]
    order = plan["_order"]
    if req.action:
        order = order[plan["_best"][order] == actions.ACTION_KEYS.index(req.action)]
    if len(order) == 0:
        raise HTTPException(status_code=400, detail="No attempts are worth a follow-up with these settings.")

    code = _next_code(db, ctx.workspace.id)
    seed = sum(ord(ch) for ch in f"{ctx.workspace.id}:{code}")
    hold = actions.assign_holdout(len(order), P["econ"]["holdout_pct"], seed)
    rows = []
    by_action: dict[str, dict[str, Any]] = {a: {"contacts": 0, "holdout": 0, "chances": [], "expected_bookings": 0.0} for a in actions.ACTION_KEYS}
    for k, i in enumerate(order.tolist()):
        a = actions.ACTION_KEYS[int(plan["_best"][i])]
        h = bool(hold[k])
        rows.append([int(cands[i]), int(plan["_best"][i]), round(float(plan["_pc"][i]), 4), int(h)])
        g = by_action[a]
        if h:
            g["holdout"] += 1
        else:
            g["contacts"] += 1
            g["chances"].append(float(plan["_pc"][i]))
            g["expected_bookings"] += float(plan["_rec"][i])
    summary_actions = {
        a: {
            "contacts": g["contacts"],
            "holdout": g["holdout"],
            "avg_chance": round(float(np.mean(g["chances"])), 4) if g["chances"] else None,
            "expected_bookings": round(g["expected_bookings"], 2),
        }
        for a, g in by_action.items()
    }
    lang_msgs = req.messages or actions.rule_messages("zh" if req.language == "zh" else "en", {})
    summary = {
        "by_action": summary_actions,
        "contacts": sum(v["contacts"] for v in summary_actions.values()),
        "holdout": sum(v["holdout"] for v in summary_actions.values()),
        "expected_bookings": round(sum(v["expected_bookings"] for v in summary_actions.values()), 2),
        "period_days": plan["days"],
        "messages": lang_msgs,
        "filter": {"action": req.action, "max_contacts": req.max_contacts},
    }
    run_id = None
    if req.agent_run_id:
        run = db.query(AgentRun).filter(AgentRun.id == req.agent_run_id, AgentRun.workspace_id == ctx.workspace.id).first()
        run_id = run.id if run else None
    who = f"{ctx.user.full_name} ({ctx.role})"
    c = Campaign(
        workspace_id=ctx.workspace.id,
        code=code,
        name=(req.name or "").strip()[:200] or f"Win-back {datetime.now(timezone.utc):%Y-%m-%d}",
        dataset_id=P["L"]["snap"].id,
        model_id=P["L"]["model"].id,
        status="Running" if req.approve_immediately else "Pending approval",
        holdout_pct=P["econ"]["holdout_pct"],
        economics_json=json.dumps(P["econ"]),
        values_json=json.dumps(P["values"]),
        summary_json=json.dumps(summary, ensure_ascii=False),
        rows_json=json.dumps(rows, separators=(",", ":")),
        created_by_name=who,
        approved_by_name=who if req.approve_immediately else None,
        agent_run_id=run_id,
    )
    db.add(c)
    db.flush()
    log_audit(
        db,
        workspace_id=ctx.workspace.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.role,
        action="CAMPAIGN_CREATED",
        entity_type="campaign",
        entity_ref=code,
        detail=f"{summary['contacts']} contacts + {summary['holdout']} hold-out; expected {summary['expected_bookings']} bookings.",
    )
    db.commit()
    return serialize_campaign(c)


def _get_campaign(db: Session, ctx: WorkspaceContext, cid: int) -> Campaign:
    c = db.query(Campaign).filter(Campaign.id == cid, Campaign.workspace_id == ctx.workspace.id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Campaign not found.")
    return c


class CampaignDecision(BaseModel):
    decision: str = "approve"  # approve | reject
    note: str = ""


@router.post("/campaigns/{cid}/approve")
def approve_campaign(cid: int, req: CampaignDecision, ctx: WorkspaceContext = Depends(get_workspace_context), db: Session = Depends(get_db)):
    require_approver(ctx, "approve a win-back campaign")
    c = _get_campaign(db, ctx, cid)
    if c.status != "Pending approval":
        raise HTTPException(status_code=400, detail=f"{c.code} is {c.status}, not waiting for approval.")
    if req.decision == "reject":
        c.status = "Rejected"
        c.note = (req.note or "").strip()[:1000]
    else:
        c.status = "Running"
    c.approved_by_name = f"{ctx.user.full_name} ({ctx.role})"
    log_audit(
        db,
        workspace_id=ctx.workspace.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.role,
        action="CAMPAIGN_APPROVED" if c.status == "Running" else "CAMPAIGN_REJECTED",
        entity_type="campaign",
        entity_ref=c.code,
        detail=req.note or "",
    )
    db.commit()
    return serialize_campaign(c)


class ActionResult(BaseModel):
    contacted: Optional[int] = None
    contacted_booked: int
    holdout: Optional[int] = None
    holdout_booked: int


class CampaignResults(BaseModel):
    results: dict[str, ActionResult]


@router.post("/campaigns/{cid}/results")
def record_results(cid: int, req: CampaignResults, ctx: WorkspaceContext = Depends(get_workspace_context), db: Session = Depends(get_db)):
    require_approver(ctx, "record campaign results")
    c = _get_campaign(db, ctx, cid)
    if c.status not in ("Running", "Finished") or c.is_demo:
        raise HTTPException(status_code=400, detail=f"Results can be recorded for a running campaign; {c.code} is {c.status}.")
    summary = json.loads(c.summary_json or "{}")
    stored = {}
    for a, r in req.results.items():
        if a not in actions.ACTION_KEYS:
            raise HTTPException(status_code=400, detail=f"Unknown action {a}.")
        planned = summary.get("by_action", {}).get(a, {})
        cn = r.contacted if r.contacted is not None else int(planned.get("contacts", 0))
        hn = r.holdout if r.holdout is not None else int(planned.get("holdout", 0))
        if cn < 0 or hn < 0 or not 0 <= r.contacted_booked <= cn or not 0 <= r.holdout_booked <= hn:
            raise HTTPException(status_code=400, detail=f"{a}: bookings must be between 0 and the group size.")
        if cn == 0:
            continue
        stored[a] = {"contacted": cn, "contacted_booked": r.contacted_booked, "holdout": hn, "holdout_booked": r.holdout_booked}
    if not stored:
        raise HTTPException(status_code=400, detail="Enter results for at least one action.")
    c.results_json = json.dumps(stored)
    c.status = "Finished"
    c.finished_at = datetime.now(timezone.utc)
    out = serialize_campaign(c)
    log_audit(
        db,
        workspace_id=ctx.workspace.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.role,
        action="CAMPAIGN_RESULTS_RECORDED",
        entity_type="campaign",
        entity_ref=c.code,
        detail=f"Incremental bookings {out['measured']['incremental_bookings']}, incremental profit {out['measured']['incremental_profit']}.",
    )
    db.commit()
    return out


@router.post("/campaigns/{cid}/apply-learning")
def apply_learning(cid: int, ctx: WorkspaceContext = Depends(get_workspace_context), db: Session = Depends(get_db)):
    """Replace assumed win-back rates with the rates this campaign measured (where the hold-out was big enough)."""
    require_admin(ctx, "change win-back rates")
    c = _get_campaign(db, ctx, cid)
    s = serialize_campaign(c)
    if not s["measured"]:
        raise HTTPException(status_code=400, detail="This campaign has no recorded results.")
    if c.is_demo:
        raise HTTPException(status_code=400, detail="Example entries have simulated results and cannot change your settings.")
    econ = actions.load_economics(ctx.workspace.action_settings_json)
    changed = []
    for a, m in s["measured"]["by_action"].items():
        if m.get("measured_effectiveness") is None or m["verdict"] in ("too_small", "no_holdout"):
            continue
        econ["actions"][a]["effectiveness"] = m["measured_effectiveness"]
        econ["actions"][a]["source"] = f"measured in {c.code}"
        changed.append(f"{a} {m['assumed_effectiveness']} → {m['measured_effectiveness']}")
    if not changed:
        raise HTTPException(status_code=400, detail="No action had a hold-out group large enough (30+) to measure.")
    ctx.workspace.action_settings_json = json.dumps(econ)
    log_audit(
        db,
        workspace_id=ctx.workspace.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.role,
        action="WINBACK_RATES_LEARNED",
        entity_type="campaign",
        entity_ref=c.code,
        detail="; ".join(changed),
    )
    db.commit()
    return {"economics": econ, "changed": changed}


@router.get("/campaigns/{cid}/export.csv")
def export_campaign(cid: int, ctx: WorkspaceContext = Depends(get_workspace_context), db: Session = Depends(get_db)):
    c = _get_campaign(db, ctx, cid)
    rows = json.loads(c.rows_json or "[]")
    if not rows:
        raise HTTPException(status_code=400, detail="This campaign has no attempt list (example entry).")
    L = load_prediction(db, ctx)
    records = L["ctx"]["records"] if L["snap"].id == c.dataset_id else None
    msgs = (json.loads(c.summary_json or "{}").get("messages")) or {}
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["campaign", "rank", "attempt_id", "group", "action", "booking_chance", "route", "booking_origin", "sales_channel", "purchase_lead", "visitor_id", "message_subject", "message_body"])
    for rank, (idx, a_i, chance, hold) in enumerate(rows, start=1):
        a = actions.ACTION_KEYS[a_i]
        rec = records[idx] if records is not None and idx < len(records) else {}
        group = "holdout" if hold else "contact"
        m = msgs.get(a, {}) if not hold else {}
        w.writerow([c.code, rank, idx, group, a, chance, rec.get("route", ""), rec.get("market", ""), rec.get("channel", ""), rec.get("lead", ""), rec.get("vid") or "", m.get("subject", ""), m.get("body", "")])
    data = buf.getvalue().encode("utf-8-sig")
    return StreamingResponse(
        io.BytesIO(data),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{c.code}-follow-up-list.csv"'},
    )
