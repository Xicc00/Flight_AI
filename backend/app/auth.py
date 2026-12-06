import base64
import hashlib
from datetime import datetime, timedelta, timezone
from typing import Optional
import bcrypt
import jwt
from cryptography.fernet import Fernet, InvalidToken
from fastapi import Depends, Header, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from .config import settings
from .database import get_db
from .models import AuditLog, User, Workspace, WorkspaceMember

security = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    salt = bcrypt.gensalt()
    return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except Exception:
        return False


def create_access_token(user_id: int, email: str) -> str:
    expire = datetime.now(timezone.utc) + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    payload = {"sub": str(user_id), "email": email, "exp": expire}
    return jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
    db: Session = Depends(get_db),
) -> User:
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please log in or select a demo account.",
        )
    token = credentials.credentials
    try:
        payload = jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
        user_id = int(payload.get("sub", "0"))
    except Exception:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token.")

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found.")
    return user


class WorkspaceContext:
    def __init__(self, user: User, workspace: Workspace, role: str):
        self.user = user
        self.workspace = workspace
        self.role = role

    @property
    def can_approve(self) -> bool:
        return self.role in ("approver", "admin")

    @property
    def is_admin(self) -> bool:
        return self.role == "admin"


def get_workspace_context(
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-Id"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> WorkspaceContext:
    query = db.query(WorkspaceMember).filter(WorkspaceMember.user_id == user.id)
    member: Optional[WorkspaceMember] = None
    if x_workspace_id and str(x_workspace_id).isdigit():
        member = query.filter(WorkspaceMember.workspace_id == int(x_workspace_id)).first()
    if not member:
        member = query.order_by(WorkspaceMember.id.asc()).first()
    if not member:
        raise HTTPException(status_code=403, detail="User has no workspace membership.")
    ws = db.query(Workspace).filter(Workspace.id == member.workspace_id).first()
    if not ws:
        raise HTTPException(status_code=404, detail="Workspace not found.")
    return WorkspaceContext(user=user, workspace=ws, role=member.role)


def log_audit(
    db: Session,
    workspace_id: int,
    actor_name: str,
    actor_role: str,
    action: str,
    entity_type: str = "system",
    entity_ref: str = "",
    detail: str = "",
) -> None:
    entry = AuditLog(
        workspace_id=workspace_id,
        actor_name=actor_name,
        actor_role=actor_role,
        action=action,
        entity_type=entity_type,
        entity_ref=entity_ref,
        detail=detail,
    )
    db.add(entry)


def require_admin(ctx: WorkspaceContext, action: str = "do this") -> None:
    if not ctx.is_admin:
        raise HTTPException(
            status_code=403,
            detail=f"Only a workspace Admin can {action}. Your role: {ctx.role}.",
        )


def require_approver(ctx: WorkspaceContext, action: str = "do this") -> None:
    if not ctx.can_approve:
        raise HTTPException(
            status_code=403,
            detail=f"Only the E-Commerce Lead (approver) or an Admin can {action}. Your role: {ctx.role}.",
        )


# --- Secrets at rest -------------------------------------------------------------------
# Workspace LLM API keys are stored encrypted (Fernet). The encryption key is derived from
# the server's JWT secret, so a copied database file alone does not reveal the keys.
_ENC_PREFIX = "enc:v1:"


def _fernet() -> Fernet:
    digest = hashlib.sha256(("flightpulse-secrets:" + settings.JWT_SECRET_KEY).encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt_secret(plain: Optional[str]) -> Optional[str]:
    if not plain:
        return None
    return _ENC_PREFIX + _fernet().encrypt(plain.encode("utf-8")).decode("ascii")


def decrypt_secret(stored: Optional[str]) -> Optional[str]:
    """Returns the plain secret. Values saved before encryption was added are returned as-is.
    If the server secret changed and the value can no longer be decrypted, returns None."""
    if not stored:
        return None
    if not stored.startswith(_ENC_PREFIX):
        return stored
    try:
        return _fernet().decrypt(stored[len(_ENC_PREFIX):].encode("ascii")).decode("utf-8")
    except (InvalidToken, ValueError):
        return None


def mask_secret(secret: Optional[str]) -> Optional[str]:
    if not secret:
        return None
    s = secret.strip()
    if len(s) <= 8:
        return "••••••••"
    return f"{s[:4]}••••{s[-4:]}"
