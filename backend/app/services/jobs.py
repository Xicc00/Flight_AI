"""Scheduled jobs — run inside the app (no cron needed), by one process only (file lock on storage).

| job            | when (business time, JOBS_UTC_OFFSET_HOURS)   | what                                                        |
| backup         | daily at BACKUP_HOUR                          | consistent copy of the SQLite database (backup.py)          |
| weekly_report  | weekly on WEEKLY_REPORT_WEEKDAY at _HOUR      | saves this week's one-page report for every workspace        |
| demo_uploads   | hourly                                        | public demo only: visitor uploads removed after the TTL      |
| demo_reset     | daily during DEMO_RESET_HOUR                  | public demo only: demo workspace back to its first-start state |

The demo jobs run only while DEMO_LOGIN_ENABLED and DEMO_RESET_ENABLED are on. Weekly reports are
rule-based (no LLM call), so the schedule never spends AI credits. Last-run times are kept in
STORAGE_DIR/.jobs_state.json so a restart does not repeat a job.
"""

from __future__ import annotations

import json
import logging
import threading
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Optional

from ..config import STORAGE_DIR, settings

log = logging.getLogger("flightpulse.jobs")

_STATE_FILE = STORAGE_DIR / ".jobs_state.json"
_LOCK_FILE = STORAGE_DIR / ".jobs.lock"
_thread: Optional[threading.Thread] = None
_stop = threading.Event()
_lock_handle = None
_last_errors: dict[str, str] = {}


def business_now() -> datetime:
    return datetime.now(timezone(timedelta(hours=settings.JOBS_UTC_OFFSET_HOURS)))


def _load_state() -> dict[str, str]:
    try:
        return json.loads(_STATE_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _save_state(state: dict[str, str]) -> None:
    try:
        _STATE_FILE.write_text(json.dumps(state, indent=1), encoding="utf-8")
    except OSError:
        pass


def due(job: str, now: datetime, state: dict[str, str]) -> bool:
    """Whether a job should run now. `state` holds the period key of each job's last run."""
    if job == "demo_uploads":
        return state.get(job) != now.strftime("%Y-%m-%dT%H")
    if job == "backup":
        return now.hour >= settings.BACKUP_HOUR and state.get(job) != now.strftime("%Y-%m-%d")
    if job == "demo_reset":
        # Only inside the reset hour: a deploy later in the day must not wipe what was prepared for a demo.
        return now.hour == settings.DEMO_RESET_HOUR and state.get(job) != now.strftime("%Y-%m-%d")
    if job == "weekly_report":
        y, w, d = now.isocalendar()
        week = f"{y}-W{w:02d}"
        on_or_after = (d - 1) > settings.WEEKLY_REPORT_WEEKDAY or (
            (d - 1) == settings.WEEKLY_REPORT_WEEKDAY and now.hour >= settings.WEEKLY_REPORT_HOUR
        )
        return on_or_after and state.get(job) != week
    return False


def period_key(job: str, now: datetime) -> str:
    if job == "demo_uploads":
        return now.strftime("%Y-%m-%dT%H")
    if job == "weekly_report":
        y, w, _ = now.isocalendar()
        return f"{y}-W{w:02d}"
    return now.strftime("%Y-%m-%d")


# --- job bodies ------------------------------------------------------------------------------

def _job_backup() -> str:
    from .backup import create_backup

    made = create_backup("daily", keep=settings.BACKUP_KEEP)
    return made.name if made else "skipped (not SQLite)"


def _job_weekly_report() -> str:
    from ..database import SessionLocal
    from ..models import Workspace
    from ..routers.report_router import build_current_report_payload, save_report

    saved = 0
    with SessionLocal() as db:
        for ws in db.query(Workspace).all():
            if not ws.active_dataset_id:
                continue
            try:
                payload = build_current_report_payload(db, ws, "Scheduled weekly report")
                if payload:
                    save_report(db, ws, payload, "Scheduled weekly report")
                    saved += 1
            except Exception as exc:  # one bad workspace must not stop the others
                log.warning("weekly report failed for workspace %s: %s", ws.id, exc)
        db.commit()
    return f"{saved} report(s)"


def _demo_jobs_on() -> bool:
    return settings.DEMO_LOGIN_ENABLED and settings.DEMO_RESET_ENABLED


def _job_demo_uploads() -> str:
    if not _demo_jobs_on():
        return "skipped (demo login off)"
    from ..database import SessionLocal
    from .demo import cleanup_demo_uploads

    with SessionLocal() as db:
        return f"{cleanup_demo_uploads(db, settings.DEMO_UPLOAD_TTL_HOURS)} removed"


def _job_demo_reset() -> str:
    if not _demo_jobs_on():
        return "skipped (demo login off)"
    from ..database import SessionLocal
    from .demo import reset_demo_workspace

    with SessionLocal() as db:
        return json.dumps(reset_demo_workspace(db))


JOBS: dict[str, Callable[[], str]] = {
    "backup": _job_backup,
    "demo_uploads": _job_demo_uploads,
    "demo_reset": _job_demo_reset,
    "weekly_report": _job_weekly_report,
}


def run_due_jobs(now: Optional[datetime] = None) -> dict[str, str]:
    """Runs every job that is due. Returns {job: result} for the ones that ran."""
    now = now or business_now()
    state = _load_state()
    ran: dict[str, str] = {}
    for name, fn in JOBS.items():
        if not due(name, now, state):
            continue
        try:
            ran[name] = fn()
            _last_errors.pop(name, None)
        except Exception as exc:
            ran[name] = f"failed: {exc}"
            _last_errors[name] = f"{now.isoformat(timespec='minutes')}: {exc}"
            log.exception("job %s failed", name)
        state[name] = period_key(name, now)
        state[f"{name}_at"] = now.isoformat(timespec="seconds")
        _save_state(state)
    return ran


def _acquire_lock() -> bool:
    """Only one process runs the scheduler (file lock on the storage volume)."""
    global _lock_handle
    try:
        import fcntl
    except ImportError:  # Windows: single process assumed
        return True
    try:
        _lock_handle = open(_LOCK_FILE, "w")
        fcntl.flock(_lock_handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return True
    except OSError:
        return False


def _loop() -> None:
    while not _stop.wait(60):
        try:
            run_due_jobs()
        except Exception:
            log.exception("job loop error")


def start() -> bool:
    global _thread
    if not settings.JOBS_ENABLED or _thread is not None:
        return False
    if not _acquire_lock():
        log.info("Another process runs the scheduled jobs.")
        return False
    _stop.clear()
    _thread = threading.Thread(target=_loop, name="flightpulse-jobs", daemon=True)
    _thread.start()
    return True


def stop() -> None:
    global _thread
    _stop.set()
    _thread = None


def status() -> dict[str, Any]:
    state = _load_state()
    return {
        "enabled": settings.JOBS_ENABLED,
        "running": _thread is not None,
        "business_time": business_now().isoformat(timespec="minutes"),
        "demo_jobs_active": _demo_jobs_on(),
        "jobs": {
            name: {"last_period": state.get(name), "last_run_at": state.get(f"{name}_at"), "last_error": _last_errors.get(name)}
            for name in JOBS
        },
    }
