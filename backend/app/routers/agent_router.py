import json
import time
import httpx
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..auth import WorkspaceContext, get_workspace_context, log_audit, require_admin
from ..database import get_db
from ..models import AgentRun, Experiment
from ..schemas import AgentChatRequest, AgentDraftRequest, TestLlmRequest
from ..services.llm_gateway import (
    base_url_problem,
    resolve_llm_config,
    run_analyst_chat_agent,
    run_weekly_planning_agent,
)
from ..services.guards import ai_guard
from ..services.runtime_cache import get_parsed_dataset, get_scored_dataset
from .analytics_router import _resolve_snap_and_model

router = APIRouter(prefix="/api/agent", tags=["agent"])


def _load_past_exps_for_agent(db: Session, workspace_id: int) -> list[dict]:
    exps = db.query(Experiment).filter(Experiment.workspace_id == workspace_id).order_by(Experiment.id.asc()).all()
    out = []
    for e in exps:
        try:
            res = json.loads(e.result_json) if e.result_json else None
        except Exception:
            res = None
        out.append({
            "id": e.exp_code,
            "exp_code": e.exp_code,
            "pattern_key": e.pattern_key,
            "pattern_label": e.pattern_label,
            "group": e.pattern_label,
            "change": e.change_to_test,
            "change_to_test": e.change_to_test,
            "status": e.status,
            "example_entry": e.is_demo,
            "result": (
                {
                    "control_rate": res["control_rate"],
                    "variant_rate": res["variant_rate"],
                    "relative_lift": res["relative_lift"],
                    "p_value": res["p_value"],
                    "verdict": res["verdict"],
                    "srm_detected": res["srm"]["srm_detected"],
                }
                if res
                else None
            ),
        })
    return out


@router.post("/draft-brief")
async def api_draft_brief(
    req: AgentDraftRequest,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    snap, model_row = _resolve_snap_and_model(db, ctx, req.dataset_id)
    if not snap:
        raise HTTPException(status_code=400, detail="Load a booking dataset first.")
    ds = get_parsed_dataset(snap)
    if ds.get("blocked"):
        raise HTTPException(status_code=400, detail="Dataset failed C1 data check.")

    _, scored = get_scored_dataset(snap, model_row)
    past_exps = _load_past_exps_for_agent(db, ctx.workspace.id)

    result = await run_weekly_planning_agent(
        ds=ds,
        scored=scored,
        ws=ctx.workspace,
        past_exps=past_exps,
        focus_pattern_key=req.focus_pattern_key,
        language=req.language,
        usage_key=f"user:{ctx.user.id}",
    )

    # Keep a record of every draft: the Pilot Metrics page measures how many are approved and how the tests end.
    brief = result.get("brief") or {}
    run = AgentRun(
        workspace_id=ctx.workspace.id,
        dataset_id=snap.id,
        user_name=f"{ctx.user.full_name} ({ctx.role})",
        mode=result.get("mode", "rule_based"),
        provider=str(result.get("provider", "builtin")),
        model=str(result.get("model", "none")),
        pattern_key=str(brief.get("pattern_key", "")),
        pattern_label=str(brief.get("pattern_label", "")),
        change_to_test=str(brief.get("change_to_test", "")),
        relative_lift=float(brief.get("relative_lift") or 0.0),
        tools_used_json=json.dumps(result.get("tools_used", [])),
        brief_json=json.dumps(brief, default=str),
        llm_error=result.get("llm_error"),
    )
    db.add(run)
    db.flush()
    result["run_id"] = run.id
    if isinstance(result.get("brief"), dict):
        result["brief"]["run_id"] = run.id

    log_audit(
        db,
        workspace_id=ctx.workspace.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.role,
        action="AGENT_DRAFTED_BRIEF",
        entity_type="brief",
        entity_ref=result["brief"]["pattern_key"],
        detail=f"Mode={result['mode']} ({result['provider']}/{result['model']}), tools={','.join(result['tools_used'])}.",
    )
    db.commit()
    return result


@router.post("/chat")
async def api_analyst_chat(
    req: AgentChatRequest,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    if not req.question.strip():
        raise HTTPException(status_code=400, detail="Question cannot be empty.")

    snap, model_row = _resolve_snap_and_model(db, ctx, req.dataset_id)
    if not snap:
        raise HTTPException(status_code=400, detail="Load a booking dataset first.")
    ds = get_parsed_dataset(snap)
    if ds.get("blocked"):
        raise HTTPException(status_code=400, detail="Dataset failed C1 data check.")

    _, scored = get_scored_dataset(snap, model_row)
    past_exps = _load_past_exps_for_agent(db, ctx.workspace.id)

    return await run_analyst_chat_agent(
        question=req.question.strip(),
        history=req.history,
        ds=ds,
        scored=scored,
        ws=ctx.workspace,
        past_exps=past_exps,
        language=req.language,
        usage_key=f"user:{ctx.user.id}",
        extra_tools=_prediction_tools(ctx, snap, model_row, ds),
    )


def _prediction_tools(ctx: WorkspaceContext, snap, model_row, ds):
    """Booking-chance tools for the analyst chat: explain one attempt, and the win-back plan."""
    import numpy as np

    from ..services import actions as actions_svc
    from ..services import predict as predict_svc
    from ..services.runtime_cache import get_prediction_context

    if model_row is None:
        return None
    _forest, pctx = get_prediction_context(snap, model_row)
    if pctx is None:
        return None
    econ = actions_svc.load_economics(ctx.workspace.action_settings_json)
    values = actions_svc.booking_values(ds, ctx.workspace.avg_booking_value, ctx.workspace.gross_margin_pct)

    def explain(args):
        try:
            idx = int(args.get("idx"))
        except (TypeError, ValueError):
            return {"error": "idx must be an attempt number"}
        if not 0 <= idx < len(pctx["records"]):
            return {"error": f"attempt #{idx} is not in this export (0-{len(pctx['records']) - 1})"}
        e = predict_svc.explain_attempt(pctx, idx)
        opts = actions_svc.action_gains_for(e["chance"], econ, values)
        best = max(opts, key=lambda o: o["expected_gain"])
        return {
            "idx": idx,
            "chance": e["chance"],
            "typical_chance": e["typical_chance"],
            "booked": e["booked"],
            "attempt": e["attempt"],
            "top_reasons": [{"factor": r["label"], "value": r["value"], "effect_pts": round(r["effect"] * 100, 1)} for r in e["reasons"][:5]],
            "best_follow_up": best["label"] if best["expected_gain"] > 0 else "no follow-up",
            "best_gain": best["expected_gain"],
        }

    def plan(_args):
        cands = np.where(pctx["y"] == 0)[0]
        p = actions_svc.public_plan(actions_svc.build_plan(pctx["p"], cands, econ, values, days=float(ds.get("weeks") or 4.0) * 7.0))
        p.pop("profit_curve", None)
        return p

    decl = [
        {
            "name": "explain_attempt",
            "description": "Booking chance of one attempt (by number), compared with a typical attempt, its five biggest factors in percentage points, its outcome, and the best follow-up.",
            "parameters": {"type": "object", "properties": {"idx": {"type": "integer"}}, "required": ["idx"]},
        },
        {
            "name": "winback_plan",
            "description": "The win-back plan for attempts that did not book: contacts, expected bookings, cost and gain per follow-up (agent call, price lock, reminder).",
            "parameters": {"type": "object", "properties": {}},
        },
    ]
    return decl, {"explain_attempt": explain, "winback_plan": plan}


@router.get("/usage")
def api_ai_usage(ctx: WorkspaceContext = Depends(get_workspace_context)):
    """How much of the live-AI allowance the signed-in user and the server have used."""
    return ai_guard.usage(f"user:{ctx.user.id}")


@router.post("/test-connection")
async def test_llm_connection(
    req: TestLlmRequest,
    ctx: WorkspaceContext = Depends(get_workspace_context),
):
    require_admin(ctx, "test or change the AI provider settings")
    problem = base_url_problem(req.base_url)
    if problem:
        raise HTTPException(status_code=400, detail=problem)
    cfg = resolve_llm_config(
        ctx.workspace,
        override={
            "provider": req.provider,
            "api_key": req.api_key,
            "model": req.model,
            "base_url": req.base_url,
        },
    )
    if not cfg["api_key"]:
        return {
            "ok": False,
            "mode": "rule_based",
            "provider": cfg["provider"],
            "model": cfg["model"],
            "message": cfg.get("note") or "No API key available. Drafts and answers will be rule-based (no language model).",
        }

    t0 = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            if cfg["provider"] == "gemini":
                url = f"https://generativelanguage.googleapis.com/v1beta/models/{cfg['model']}:generateContent?key={cfg['api_key']}"
                r = await client.post(url, json={"contents": [{"parts": [{"text": "Reply with OK"}]}]})
            elif cfg["provider"] == "anthropic":
                url = "https://api.anthropic.com/v1/messages"
                headers = {"x-api-key": cfg["api_key"], "anthropic-version": "2023-06-01", "content-type": "application/json"}
                r = await client.post(url, headers=headers, json={"model": cfg["model"], "max_tokens": 16, "messages": [{"role": "user", "content": "Reply with OK"}]})
            else:
                url = f"{cfg['base_url']}/chat/completions"
                headers = {"Authorization": f"Bearer {cfg['api_key']}", "Content-Type": "application/json"}
                r = await client.post(url, headers=headers, json={"model": cfg["model"], "max_tokens": 16, "messages": [{"role": "user", "content": "Reply with OK"}]})

            latency_ms = int((time.perf_counter() - t0) * 1000)
            if r.status_code >= 400:
                return {
                    "ok": False,
                    "provider": cfg["provider"],
                    "model": cfg["model"],
                    "latency_ms": latency_ms,
                    "message": f"HTTP {r.status_code}: {r.text[:180]}",
                }
            return {
                "ok": True,
                "provider": cfg["provider"],
                "model": cfg["model"],
                "latency_ms": latency_ms,
                "message": f"Connected successfully to {cfg['provider']} ({cfg['model']}) in {latency_ms} ms.",
            }
    except Exception as exc:
        return {
            "ok": False,
            "provider": cfg["provider"],
            "model": cfg["model"],
            "message": str(exc),
        }
