import json
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..auth import WorkspaceContext, get_workspace_context, log_audit, require_admin, require_approver
from ..database import get_db
from ..models import AgentRun, DatasetSnapshot, Experiment
from ..schemas import (
    ApproveExperimentRequest,
    CreateExperimentRequest,
    RecordResultRequest,
    StatusUpdateRequest,
)
from ..services.analytics_engine import (
     LIFTS,
    compute_feasibility,
    compute_ice_score,
    detect_experiment_conflicts,
    evaluate_experiment_result,
    fmt_int,
    fmt_pct,
    parse_seg_key,
    segment_stats,
)
from ..services.runtime_cache import get_parsed_dataset
from ..services.seed import create_seed_exp001

router = APIRouter(prefix="/api/experiments", tags=["experiments"])

VALID_STATUSES = {
    "Pending Approval",
    "Planned",
    "Running",
    "Finished",
    "Rolled Out",
    "Stopped",
    "Rejected",
}


def serialize_experiment(e: Experiment, all_exps: list[Experiment] | None = None) -> dict:
    try:
        guardrails = json.loads(e.guardrail_metrics_json or "[]")
    except Exception:
        guardrails = []
    try:
        risks = json.loads(e.risks_json or "[]")
    except Exception:
        risks = []
    try:
        result = json.loads(e.result_json) if e.result_json else None
    except Exception:
        result = None

    conflicts = []
    if all_exps and e.status in ("Pending Approval", "Planned", "Running"):
        others = [
            {
                "exp_code": o.exp_code,
                "pattern_key": o.pattern_key,
                "pattern_label": o.pattern_label,
                "change_to_test": o.change_to_test,
                "status": o.status,
            }
            for o in all_exps
            if o.id != e.id
        ]
        conflicts = detect_experiment_conflicts(e.pattern_key, others)

    return {
        "id": e.id,
        "dataset_id": e.dataset_id,
        "exp_code": e.exp_code,
        "pattern_key": e.pattern_key,
        "pattern_label": e.pattern_label,
        "pattern_statement": e.pattern_statement,
        "why_this_pattern": e.why_this_pattern,
        "hypothesis": e.hypothesis,
        "change_to_test": e.change_to_test,
        "control_desc": e.control_desc,
        "target_filter": e.target_filter,
        "primary_metric": e.primary_metric,
        "guardrail_metrics": guardrails,
        "decision_rule": e.decision_rule,
        "risks": risks,
        "manager_question": e.manager_question,
        "source": e.source,
        "agent_run_id": e.agent_run_id,
        "baseline_rate": e.baseline_rate,
        "relative_lift": e.relative_lift,
        "target_rate": e.target_rate,
        "per_group_sample": e.per_group_sample,
        "planned_weeks": e.planned_weeks,
        "weekly_attempts": e.weekly_attempts,
        "ice": {
            "impact": e.ice_impact,
            "confidence": e.ice_confidence,
            "ease": e.ice_ease,
            "score": e.ice_score,
        },
        "est_monthly_revenue_at_stake": e.est_monthly_revenue_at_stake,
        "status": e.status,
        "created_by_name": e.created_by_name,
        "approved_by_name": e.approved_by_name,
        "approval_note": e.approval_note,
        "approved_at": e.approved_at.isoformat() if e.approved_at else None,
        "is_demo": e.is_demo,
        "control_attempts": e.control_attempts,
        "control_bookings": e.control_bookings,
        "variant_attempts": e.variant_attempts,
        "variant_bookings": e.variant_bookings,
        "result": result,
        "conflicts": conflicts,
        "created_at": e.created_at.isoformat() if e.created_at else None,
    }


@router.get("")
def list_experiments(
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    exps = (
        db.query(Experiment)
        .filter(Experiment.workspace_id == ctx.workspace.id)
        .order_by(Experiment.id.asc())
        .all()
    )
    return [serialize_experiment(e, exps) for e in exps]


def _next_exp_code(db: Session, workspace_id: int) -> str:
    """Next EXP-NNN code. Uses the highest existing number, so codes stay unique after deletions."""
    highest = 0
    for (code,) in db.query(Experiment.exp_code).filter(Experiment.workspace_id == workspace_id).all():
        try:
            highest = max(highest, int(str(code).split("-")[-1]))
        except ValueError:
            continue
    return f"EXP-{highest + 1:03d}"


@router.post("")
def create_experiment(
    req: CreateExperimentRequest,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    ws = ctx.workspace
    ds_id = req.dataset_id or ws.active_dataset_id
    snap = db.query(DatasetSnapshot).filter(DatasetSnapshot.id == ds_id, DatasetSnapshot.workspace_id == ws.id).first() if ds_id else None
    if not snap:
        raise HTTPException(status_code=400, detail="Active dataset required to verify experiment sample size.")

    ds = get_parsed_dataset(snap)
    if ds.get("blocked"):
        raise HTTPException(status_code=400, detail="Dataset is blocked.")

    # Recompute all numbers deterministically from code (Guardrail §11.1)
    seg = segment_stats(ds, parse_seg_key(req.pattern_key), ws.avg_booking_value, ws.gross_margin_pct, include_indices=False)
    if seg["n"] == 0:
        raise HTTPException(status_code=400, detail=f"Target group '{req.pattern_key}' has 0 matching attempts.")

    lift = req.relative_lift if req.relative_lift in LIFTS else 0.20
    fe = compute_feasibility(seg["rate"], seg["n"], ds["weeks"], lift)
    ice_calc = compute_ice_score(seg, fe)

    exp_code = _next_exp_code(db, ws.id)
    agent_run_id = None
    if req.agent_run_id:
        run = db.query(AgentRun).filter(AgentRun.id == req.agent_run_id, AgentRun.workspace_id == ws.id).first()
        agent_run_id = run.id if run else None

    approver_str = (req.approver_name or "").strip()
    approval_note = req.approval_note
    if req.approve_immediately:
        # Typing someone's name is not an approval: only a signed-in approver/admin can approve.
        require_approver(ctx, "approve an experiment (Analysts submit it for review instead)")
        final_approver = f"{ctx.user.full_name} ({ctx.user.title})"
        if approver_str and approver_str != final_approver:
            approval_note = f"{approval_note or ''} [Approver field said: {approver_str}]".strip()
        exp_status = "Planned"
        approved_at = datetime.now(timezone.utc)
        audit_action = "EXPERIMENT_APPROVED_AND_LOGGED"
    else:
        final_approver = None
        exp_status = "Pending Approval"
        approved_at = None
        audit_action = "EXPERIMENT_SUBMITTED_FOR_REVIEW"

    # ICE is always computed from the evidence on the server (rules in analytics_engine.ICE_RULES);
    # values sent by the browser are ignored so the log cannot be given made-up priorities.

    exp = Experiment(
        workspace_id=ws.id,
        dataset_id=snap.id,
        exp_code=exp_code,
        pattern_key=seg["key"],
        pattern_label=seg["label"],
        pattern_statement=req.pattern_statement or f"{seg['label']}: {fmt_pct(seg['rate'])} vs {fmt_pct(seg['cmp']['rate'])}.",
        why_this_pattern=req.why_this_pattern,
        hypothesis=req.hypothesis,
        change_to_test=req.change_to_test.strip(),
        control_desc=req.control_desc,
        target_filter=req.target_filter or seg["verify"],
        primary_metric=req.primary_metric,
        guardrail_metrics_json=json.dumps(req.guardrail_metrics or ["Average booking value", "Add-on revenue per booking", "Payment errors"]),
        decision_rule=req.decision_rule,
        risks_json=json.dumps(req.risks or []),
        manager_question=req.manager_question,
        source=req.source,
        baseline_rate=round(seg["rate"], 5),
        relative_lift=lift,
        target_rate=round(fe["target_rate"], 5),
        per_group_sample=fe["per_group"],
        planned_weeks=fe["weeks"],
        weekly_attempts=fe["weekly_attempts"],
        ice_impact=ice_calc["impact"],
        ice_confidence=ice_calc["confidence"],
        ice_ease=ice_calc["ease"],
        ice_score=ice_calc["score"],
        est_monthly_revenue_at_stake=seg["monthly_gbv_at_stake"],
        status=exp_status,
        created_by_name=f"{ctx.user.full_name} ({ctx.role})",
        approved_by_name=final_approver,
        approval_note=approval_note,
        approved_at=approved_at,
        is_demo=False,
        agent_run_id=agent_run_id,
    )
    db.add(exp)
    log_audit(
        db,
        workspace_id=ws.id,
        actor_name=final_approver or ctx.user.full_name,
        actor_role=ctx.role,
        action=audit_action,
        entity_type="experiment",
        entity_ref=exp_code,
        detail=f"{exp_code} ({seg['label']}): '{exp.change_to_test}' -> status={exp_status}, {fe['per_group']:,}/group, {fe['weeks']} wk.",
    )
    db.commit()
    db.refresh(exp)
    all_exps = db.query(Experiment).filter(Experiment.workspace_id == ws.id).all()
    return serialize_experiment(exp, all_exps)


@router.post("/{exp_id}/approve")
def approve_or_reject_experiment(
    exp_id: int,
    req: ApproveExperimentRequest,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    require_approver(ctx, "approve or reject queued briefs")

    exp = db.query(Experiment).filter(Experiment.id == exp_id, Experiment.workspace_id == ctx.workspace.id).first()
    if not exp:
        raise HTTPException(status_code=404, detail="Experiment not found.")

    # The audit record always names the signed-in user, never a typed-in name.
    approver_label = f"{ctx.user.full_name} ({ctx.user.title})"
    if req.decision == "reject":
        exp.status = "Rejected"
        action = "EXPERIMENT_REJECTED"
    else:
        exp.status = "Planned"
        action = "EXPERIMENT_APPROVED"

    exp.approved_by_name = approver_label
    exp.approval_note = req.note
    exp.approved_at = datetime.now(timezone.utc)

    log_audit(
        db,
        workspace_id=ctx.workspace.id,
        actor_name=approver_label,
        actor_role=ctx.role,
        action=action,
        entity_type="experiment",
        entity_ref=exp.exp_code,
        detail=f"{exp.exp_code} {exp.status}. Note: {req.note or '—'}",
    )
    db.commit()
    db.refresh(exp)
    all_exps = db.query(Experiment).filter(Experiment.workspace_id == ctx.workspace.id).all()
    return serialize_experiment(exp, all_exps)


@router.patch("/{exp_id}/status")
def update_experiment_status(
    exp_id: int,
    req: StatusUpdateRequest,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    require_approver(ctx, "change an experiment's status")
    if req.status not in VALID_STATUSES:
        raise HTTPException(status_code=400, detail=f"Invalid status '{req.status}'.")
    exp = db.query(Experiment).filter(Experiment.id == exp_id, Experiment.workspace_id == ctx.workspace.id).first()
    if not exp:
        raise HTTPException(status_code=404, detail="Experiment not found.")

    old_status = exp.status
    exp.status = req.status
    log_audit(
        db,
        workspace_id=ctx.workspace.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.role,
        action="EXPERIMENT_STATUS_CHANGED",
        entity_type="experiment",
        entity_ref=exp.exp_code,
        detail=f"{exp.exp_code} status changed from '{old_status}' to '{req.status}'.",
    )
    db.commit()
    db.refresh(exp)
    all_exps = db.query(Experiment).filter(Experiment.workspace_id == ctx.workspace.id).all()
    return serialize_experiment(exp, all_exps)


@router.post("/{exp_id}/result")
def record_experiment_result(
    exp_id: int,
    req: RecordResultRequest,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    require_approver(ctx, "record experiment results")
    if req.control_bookings > req.control_attempts or req.variant_bookings > req.variant_attempts:
        raise HTTPException(status_code=400, detail="Bookings cannot exceed attempts in either group.")
    if req.control_attempts == 0 or req.variant_attempts == 0:
        raise HTTPException(status_code=400, detail="Both control and variant attempts must be greater than 0.")

    exp = db.query(Experiment).filter(Experiment.id == exp_id, Experiment.workspace_id == ctx.workspace.id).first()
    if not exp:
        raise HTTPException(status_code=404, detail="Experiment not found.")

    res = evaluate_experiment_result(
        req.control_attempts,
        req.control_bookings,
        req.variant_attempts,
        req.variant_bookings,
    )
    exp.control_attempts = req.control_attempts
    exp.control_bookings = req.control_bookings
    exp.variant_attempts = req.variant_attempts
    exp.variant_bookings = req.variant_bookings
    exp.result_json = json.dumps(res)
    if exp.status not in ("Stopped", "Rolled Out"):
        exp.status = "Finished"

    srm_tag = " [SRM ALERT!]" if res["srm"]["srm_detected"] else ""
    log_audit(
        db,
        workspace_id=ctx.workspace.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.role,
        action="EXPERIMENT_RESULT_RECORDED",
        entity_type="experiment",
        entity_ref=exp.exp_code,
        detail=(
            f"{exp.exp_code} result: {fmt_pct(res['control_rate'])} -> {fmt_pct(res['variant_rate'])} "
            f"(p={res['p_value']:.4f}, verdict={res['verdict']}){srm_tag}."
        ),
    )
    db.commit()
    db.refresh(exp)
    all_exps = db.query(Experiment).filter(Experiment.workspace_id == ctx.workspace.id).all()
    return serialize_experiment(exp, all_exps)


@router.get("/{exp_id}/export")
def export_experiment_artifacts(
    exp_id: int,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    exp = db.query(Experiment).filter(Experiment.id == exp_id, Experiment.workspace_id == ctx.workspace.id).first()
    if not exp:
        raise HTTPException(status_code=404, detail="Experiment not found.")

    data = serialize_experiment(exp)
    ws = ctx.workspace

    md = f"""# {exp.exp_code} — Checkout Experiment Brief ({ws.name})

- **Status**: {exp.status}
- **Target Segment**: `{exp.pattern_label}` (`{exp.target_filter}`)
- **ICE Priority Score**: {exp.ice_score:.1f} / 10 (Impact {exp.ice_impact}, Confidence {exp.ice_confidence}, Ease {exp.ice_ease})
- **Est. Monthly GBV at Stake**: {ws.currency} {fmt_int(exp.est_monthly_revenue_at_stake)}
- **Approved By**: {exp.approved_by_name or 'Pending Approval'}

## 1. Evidence & Pattern
{exp.pattern_statement}

**Why this pattern**: {exp.why_this_pattern}

## 2. Hypothesis & Checkout Variant
- **Hypothesis**: {exp.hypothesis}
- **Variant (50% traffic)**: **{exp.change_to_test}**
- **Control (50% traffic)**: {exp.control_desc}

## 3. Statistical Power & Guardrails
- **Primary Metric**: {exp.primary_metric}
- **Guardrail Metrics**: {', '.join(data['guardrail_metrics'])}
- **Sample Size Required**: `{fmt_int(exp.per_group_sample)}` attempts per group (`{fmt_int(exp.per_group_sample * 2)}` total) for a `{fmt_pct(exp.relative_lift, 0)}` relative lift (`{fmt_pct(exp.baseline_rate)}` → `{fmt_pct(exp.target_rate)}`), two-sided α = 0.05, power = 80%
- **Planned Duration**: `{exp.planned_weeks}` weeks (~`{fmt_int(exp.weekly_attempts)}` target attempts/week)
- **Decision Rule**: {exp.decision_rule}

## 4. Known Risks & Confounders
""" + "\n".join(f"- {r}" for r in data["risks"])

    flag_key = f"ota_checkout_{exp.exp_code.lower().replace('-', '_')}"
    sdk_config = {
        "flag_key": flag_key,
        "experiment_id": exp.exp_code,
        "workspace": ws.slug,
        "status": exp.status,
        "allocation": {"control": 0.5, "variant": 0.5},
        "targeting_rule": parse_seg_key(exp.pattern_key),
        "sample_target_per_arm": exp.per_group_sample,
        "planned_weeks": exp.planned_weeks,
        "primary_metric": "booking_complete",
        "guardrails": data["guardrail_metrics"],
    }

    js_snippet = f"""// FlightPulse Experimentation SDK — {exp.exp_code} ({exp.pattern_label})
// Target rule: {exp.target_filter}
function assignFlightPulseVariant(visitorId, context) {{
  const matchesTarget = {json.dumps(parse_seg_key(exp.pattern_key))};
  for (const [key, expected] of Object.entries(matchesTarget)) {{
    if (String(context[key] || '') !== expected) return 'excluded';
  }}
  // Deterministic FNV-1a 32-bit hash for sticky 50/50 visitor bucketing
  let hash = 2166136261;
  const seed = `{exp.exp_code}:${{visitorId}}`;
  for (let i = 0; i < seed.length; i++) {{
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }}
  const bucket = (hash >>> 0) % 10000;
  return bucket < 5000 ? 'variant' : 'control';
}}"""

    return {
        "exp_code": exp.exp_code,
        "markdown": md,
        "sdk_json": json.dumps(sdk_config, indent=2),
        "js_snippet": js_snippet,
    }


@router.post("/reset-demo")
def reset_demo_log(
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    require_admin(ctx, "reset the experiment log (this deletes every experiment in the workspace)")
    ws = ctx.workspace
    db.query(Experiment).filter(Experiment.workspace_id == ws.id).delete()
    seed_exp = create_seed_exp001(ws.id, ws.active_dataset_id)
    db.add(seed_exp)
    log_audit(
        db,
        workspace_id=ws.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.role,
        action="EXPERIMENT_LOG_RESET",
        entity_type="experiment",
        entity_ref="EXP-001",
        detail="Reset workspace experiment log to baseline example entry EXP-001.",
    )
    db.commit()
    db.refresh(seed_exp)
    return [serialize_experiment(seed_exp)]
