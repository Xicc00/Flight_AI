import re
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from ..config import settings
from ..auth import create_access_token, get_current_user, hash_password, log_audit, verify_password
from ..database import get_db
from ..models import User, Workspace, WorkspaceMember
from ..schemas import DemoSwitchRequest, LoginRequest, RegisterRequest
from ..services.guards import client_ip, login_throttle, register_window
from ..services.seed import create_seed_exp001

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _serialize_user_session(db: Session, user: User) -> dict:
    memberships = db.query(WorkspaceMember).filter(WorkspaceMember.user_id == user.id).all()
    workspaces = []
    for m in memberships:
        ws = db.query(Workspace).filter(Workspace.id == m.workspace_id).first()
        if ws:
            workspaces.append({
                "id": ws.id,
                "slug": ws.slug,
                "name": ws.name,
                "currency": ws.currency,
                "role": m.role,
            })
    return {
        "user": {
            "id": user.id,
            "email": user.email,
            "full_name": user.full_name,
            "title": user.title,
            "is_demo": user.is_demo,
        },
        "workspaces": workspaces,
    }


@router.post("/login")
def login(req: LoginRequest, request: Request, db: Session = Depends(get_db)):
    email = req.email.strip().lower()
    ip = client_ip(request)
    wait = login_throttle.retry_after(email, ip)
    if wait:
        raise HTTPException(
            status_code=429,
            detail=f"Too many failed sign-in attempts. Try again in {max(1, wait // 60)} min.",
            headers={"Retry-After": str(wait)},
        )
    user = db.query(User).filter(User.email == email).first()
    if not user or not verify_password(req.password, user.password_hash):
        login_throttle.record_failure(email, ip)
        raise HTTPException(status_code=401, detail="Invalid email or password.")
    login_throttle.record_success(email)
    token = create_access_token(user.id, user.email)
    return {"access_token": token, "token_type": "bearer", **_serialize_user_session(db, user)}


@router.post("/register")
def register(req: RegisterRequest, request: Request, db: Session = Depends(get_db)):
    ip_key = f"register:{client_ip(request)}"
    if settings.REGISTER_MAX_PER_IP_HOUR > 0 and register_window.count(ip_key, 3600) >= settings.REGISTER_MAX_PER_IP_HOUR:
        raise HTTPException(status_code=429, detail="Too many new accounts from this address. Try again in an hour.")
    register_window.add(ip_key)
    email = req.email.strip().lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=400, detail="An account with this email already exists.")

    user = User(
        email=email,
        full_name=req.full_name.strip(),
        title=req.title.strip() or "Growth Manager",
        password_hash=hash_password(req.password),
        is_demo=False,
    )
    db.add(user)
    db.flush()

    base_slug = re.sub(r"[^a-z0-9]+", "-", req.workspace_name.lower()).strip("-") or "agency-workspace"
    slug = f"{base_slug}-{user.id}"
    ws = Workspace(
        slug=slug,
        name=req.workspace_name.strip() or "My Travel Agency OTA",
        currency="USD",
        avg_booking_value=420.0,
        gross_margin_pct=12.0,
    )
    db.add(ws)
    db.flush()

    db.add(WorkspaceMember(workspace_id=ws.id, user_id=user.id, role="admin"))
    db.add(create_seed_exp001(ws.id, None))
    log_audit(
        db,
        workspace_id=ws.id,
        actor_name=user.full_name,
        actor_role="admin",
        action="USER_REGISTERED",
        entity_type="workspace",
        entity_ref=ws.slug,
        detail=f"Created workspace '{ws.name}' for {user.email}.",
    )
    db.commit()

    token = create_access_token(user.id, user.email)
    return {"access_token": token, "token_type": "bearer", **_serialize_user_session(db, user)}


@router.post("/demo-switch")
def demo_switch(req: DemoSwitchRequest, db: Session = Depends(get_db)):
    if not settings.DEMO_LOGIN_ENABLED:
        raise HTTPException(
            status_code=403,
            detail="One-click demo login is turned off on this server. Sign in with an email and password.",
        )
    role_email_map = {
        "analyst": "growth@skypath-ota.com",
        "approver": "lead@skypath-ota.com",
        "admin": "admin@skypath-ota.com",
    }
    target_email = role_email_map.get(req.role, "growth@skypath-ota.com")
    user = db.query(User).filter(User.email == target_email).first()
    if not user:
        raise HTTPException(status_code=404, detail="Demo account not initialized.")
    token = create_access_token(user.id, user.email)
    return {"access_token": token, "token_type": "bearer", **_serialize_user_session(db, user)}


@router.get("/me")
def get_me(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _serialize_user_session(db, user)
