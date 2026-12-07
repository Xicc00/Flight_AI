"""Server housekeeping for platform admins: demo reset, backups and scheduled-job status.

A "platform admin" is an Admin of a workspace whose e-mail is listed in PLATFORM_ADMIN_EMAILS
(default: the demo admin). Workspace admins of self-registered workspaces cannot touch server-wide
things such as backups.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..auth import WorkspaceContext, get_workspace_context
from ..config import settings
from ..database import get_db
from ..services import backup, jobs
from ..services.demo import DEMO_SLUG, reset_demo_workspace

router = APIRouter(prefix="/api/admin", tags=["admin"])


def _require_platform_admin(ctx: WorkspaceContext) -> None:
    if not ctx.is_admin or ctx.user.email.lower() not in settings.PLATFORM_ADMIN_EMAILS:
        raise HTTPException(status_code=403, detail="Only a platform admin can do this.")


@router.post("/demo-reset")
def demo_reset(ctx: WorkspaceContext = Depends(get_workspace_context), db: Session = Depends(get_db)):
    if ctx.workspace.slug != DEMO_SLUG or not ctx.is_admin:
        raise HTTPException(status_code=403, detail="Only an Admin of the demo workspace can restore it.")
    return reset_demo_workspace(db)


@router.get("/backups")
def list_backups(ctx: WorkspaceContext = Depends(get_workspace_context)):
    _require_platform_admin(ctx)
    return {"database": "sqlite" if backup.sqlite_path() else "external", "backups": backup.list_backups()}


@router.post("/backups")
def create_backup(ctx: WorkspaceContext = Depends(get_workspace_context)):
    _require_platform_admin(ctx)
    made = backup.create_backup("manual", keep=10)
    if made is None:
        raise HTTPException(status_code=400, detail="This server does not use SQLite; use your database provider's backups.")
    return {"file": made.name}


@router.get("/jobs")
def job_status(ctx: WorkspaceContext = Depends(get_workspace_context)):
    _require_platform_admin(ctx)
    return jobs.status()
