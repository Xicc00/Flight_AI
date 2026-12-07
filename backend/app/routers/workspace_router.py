import re
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..auth import (
    WorkspaceContext,
    decrypt_secret,
    encrypt_secret,
    get_workspace_context,
    log_audit,
    mask_secret,
    require_admin,
)
from ..database import get_db
from ..models import AuditLog, User, Workspace, WorkspaceMember
from ..schemas import WorkspaceCreateRequest, WorkspaceUpdateRequest
from ..services.llm_gateway import base_url_problem, resolve_llm_config
from ..services.seed import create_seed_exp001

router = APIRouter(prefix="/api/workspaces", tags=["workspaces"])


def serialize_workspace(db: Session, ws: Workspace, role: str) -> dict:
    eff = resolve_llm_config(ws)
    members = db.query(WorkspaceMember).filter(WorkspaceMember.workspace_id == ws.id).all()
    team = []
    for m in members:
        u = db.query(User).filter(User.id == m.user_id).first()
        if u:
            team.append({
                "user_id": u.id,
                "full_name": u.full_name,
                "email": u.email,
                "title": u.title,
                "role": m.role,
            })
    return {
        "id": ws.id,
        "slug": ws.slug,
        "name": ws.name,
        "role": role,
        "currency": ws.currency,
        "avg_booking_value": ws.avg_booking_value,
        "gross_margin_pct": ws.gross_margin_pct,
        "min_group_size": ws.min_group_size,
        "default_weeks": ws.default_weeks,
        "hours_per_report": ws.hours_per_report if ws.hours_per_report is not None else 3.0,
        "staff_cost_per_hour": ws.staff_cost_per_hour if ws.staff_cost_per_hour is not None else 25.0,
        "active_dataset_id": ws.active_dataset_id,
        "active_model_id": ws.active_model_id,
        "llm": {
            "configured_provider": ws.llm_provider or "",
            "configured_model": ws.llm_model or "",
            "configured_base_url": ws.llm_base_url or "",
            "has_workspace_key": bool(decrypt_secret(ws.llm_api_key)),
            "masked_workspace_key": mask_secret(decrypt_secret(ws.llm_api_key)),
            "key_source": eff.get("key_source", "none"),
            "note": eff.get("note", ""),
            "effective_provider": eff["provider"],
            "effective_model": eff["model"],
            "live_llm_ready": bool(eff["api_key"]),
        },
        "team": team,
    }


@router.get("/current")
def get_current_workspace(
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    return serialize_workspace(db, ctx.workspace, ctx.role)


@router.patch("/current")
def update_current_workspace(
    req: WorkspaceUpdateRequest,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    require_admin(ctx, "change workspace settings or AI keys")
    ws = ctx.workspace
    changed = []
    if req.llm_base_url is not None:
        problem = base_url_problem(req.llm_base_url.strip() or None)
        if problem:
            raise HTTPException(status_code=400, detail=problem)
    if req.hours_per_report is not None and not 0 <= req.hours_per_report <= 80:
        raise HTTPException(status_code=400, detail="Hours per weekly report must be between 0 and 80.")
    if req.staff_cost_per_hour is not None and not 0 <= req.staff_cost_per_hour <= 10000:
        raise HTTPException(status_code=400, detail="Staff cost per hour must be between 0 and 10,000.")
    if req.name is not None and req.name.strip():
        ws.name = req.name.strip()
        changed.append("name")
    if req.currency is not None and req.currency.strip():
        ws.currency = req.currency.strip().upper()[:8]
        changed.append("currency")
    if req.avg_booking_value is not None and req.avg_booking_value > 0:
        ws.avg_booking_value = float(req.avg_booking_value)
        changed.append("avg_booking_value")
    if req.gross_margin_pct is not None and 0 < req.gross_margin_pct <= 100:
        ws.gross_margin_pct = float(req.gross_margin_pct)
        changed.append("gross_margin_pct")
    if req.min_group_size is not None and req.min_group_size >= 20:
        ws.min_group_size = int(req.min_group_size)
        changed.append("min_group_size")
    if req.default_weeks is not None and req.default_weeks >= 0.5:
        ws.default_weeks = float(req.default_weeks)
        changed.append("default_weeks")
    if req.hours_per_report is not None and 0 <= req.hours_per_report <= 80:
        ws.hours_per_report = float(req.hours_per_report)
        changed.append("hours_per_report")
    if req.staff_cost_per_hour is not None and 0 <= req.staff_cost_per_hour <= 10000:
        ws.staff_cost_per_hour = float(req.staff_cost_per_hour)
        changed.append("staff_cost_per_hour")
    if req.llm_provider is not None:
        ws.llm_provider = req.llm_provider.strip() or None
        changed.append("llm_provider")
    if req.llm_model is not None:
        ws.llm_model = req.llm_model.strip() or None
        changed.append("llm_model")
    if req.llm_base_url is not None:
        new_base = req.llm_base_url.strip() or None
        if new_base != ws.llm_base_url:
            ws.llm_base_url = new_base
            changed.append("llm_base_url")
            # A saved key must not follow a new URL: the admin has to enter it again.
            if req.llm_api_key is None and ws.llm_api_key:
                ws.llm_api_key = None
                changed.append("llm_api_key (cleared because the base URL changed)")
    if req.llm_api_key is not None:
        # Empty string clears the workspace key; non-empty replaces it (stored encrypted)
        ws.llm_api_key = encrypt_secret(req.llm_api_key.strip() or None)
        changed.append("llm_api_key")

    log_audit(
        db,
        workspace_id=ws.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.role,
        action="WORKSPACE_SETTINGS_UPDATED",
        entity_type="workspace",
        entity_ref=ws.slug,
        detail=f"Updated fields: {', '.join(changed) or 'none'}",
    )
    db.commit()
    db.refresh(ws)
    return serialize_workspace(db, ws, ctx.role)


@router.post("")
def create_workspace(
    req: WorkspaceCreateRequest,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    base_slug = re.sub(r"[^a-z0-9]+", "-", req.name.lower()).strip("-") or "ota-workspace"
    slug = f"{base_slug}-{ctx.user.id}-{db.query(Workspace).count() + 1}"
    ws = Workspace(
        slug=slug,
        name=req.name.strip(),
        currency=req.currency.strip().upper()[:8] or "USD",
        avg_booking_value=max(10.0, float(req.avg_booking_value)),
        gross_margin_pct=max(1.0, min(100.0, float(req.gross_margin_pct))),
    )
    db.add(ws)
    db.flush()
    db.add(WorkspaceMember(workspace_id=ws.id, user_id=ctx.user.id, role="admin"))
    db.add(create_seed_exp001(ws.id, None))
    log_audit(
        db,
        workspace_id=ws.id,
        actor_name=ctx.user.full_name,
        actor_role="admin",
        action="WORKSPACE_CREATED",
        entity_type="workspace",
        entity_ref=ws.slug,
        detail=f"Created new workspace '{ws.name}'.",
    )
    db.commit()
    return serialize_workspace(db, ws, "admin")


@router.get("/audit-logs")
def get_audit_logs(
    limit: int = 50,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    logs = (
        db.query(AuditLog)
        .filter(AuditLog.workspace_id == ctx.workspace.id)
        .order_by(AuditLog.id.desc())
        .limit(min(200, max(1, limit)))
        .all()
    )
    return [
        {
            "id": l.id,
            "actor_name": l.actor_name,
            "actor_role": l.actor_role,
            "action": l.action,
            "entity_type": l.entity_type,
            "entity_ref": l.entity_ref,
            "detail": l.detail,
            "created_at": l.created_at.isoformat() if l.created_at else None,
        }
        for l in logs
    ]
