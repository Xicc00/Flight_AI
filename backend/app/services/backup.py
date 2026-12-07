"""Database backups (SQLite).

A backup is a consistent copy of the live database made with SQLite's online backup API, so it can
be taken while the app is running. Copies are kept in STORAGE_DIR/backups:

- daily at BACKUP_HOUR (business time, see jobs.py), keeping the newest BACKUP_KEEP daily copies;
- before every schema migration (kept: the newest 5);
- on demand by an Admin (POST /api/admin/backups).

PostgreSQL deployments should use the provider's own backups (pg_dump / managed snapshots); the
functions below then report that nothing was copied.

Command line (inside the container):
    python -m app.services.backup list
    python -m app.services.backup create
    python -m app.services.backup restore flightpulse-20261207-030000000-daily.db   # stop the app first
"""

from __future__ import annotations

import shutil
import sqlite3
import sys
from datetime import datetime
from pathlib import Path
from typing import Optional

from ..config import BACKUPS_DIR, settings

PREFIX = "flightpulse-"


def sqlite_path(database_url: Optional[str] = None) -> Optional[Path]:
    url = database_url or settings.DATABASE_URL
    if not url.startswith("sqlite:///"):
        return None
    return Path(url[len("sqlite:///"):])


def create_backup(kind: str = "manual", keep: Optional[int] = None, database_url: Optional[str] = None) -> Optional[Path]:
    """Copies the database to BACKUPS_DIR. Returns the new file, or None for a non-SQLite database."""
    src = sqlite_path(database_url)
    if src is None or not src.exists():
        return None
    BACKUPS_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S%f")[:-3]  # milliseconds keep names unique
    dst = BACKUPS_DIR / f"{PREFIX}{stamp}-{kind}.db"
    with sqlite3.connect(str(src)) as source, sqlite3.connect(str(dst)) as target:
        source.backup(target)
    if keep is not None:
        prune(kind, keep)
    return dst


def list_backups() -> list[dict]:
    if not BACKUPS_DIR.exists():
        return []
    out = []
    for p in sorted(BACKUPS_DIR.glob(f"{PREFIX}*.db"), key=lambda x: x.stat().st_mtime, reverse=True):
        st = p.stat()
        kind = p.stem[len(PREFIX):].split("-", 2)[-1] if p.stem.count("-") >= 3 else "manual"
        out.append({
            "file": p.name,
            "kind": kind,
            "size_kb": round(st.st_size / 1024, 1),
            "created_at": datetime.fromtimestamp(st.st_mtime).isoformat(timespec="seconds"),
        })
    return out


def prune(kind: str, keep: int) -> None:
    files = sorted(BACKUPS_DIR.glob(f"{PREFIX}*-{kind}*.db"), key=lambda x: x.stat().st_mtime, reverse=True)
    for old in files[max(0, keep):]:
        try:
            old.unlink()
        except OSError:
            pass


def restore_backup(file_name: str, database_url: Optional[str] = None) -> Path:
    """Replaces the live database with a backup. Run only while the app is stopped."""
    src = (BACKUPS_DIR / file_name).resolve()
    if src.parent != BACKUPS_DIR.resolve() or not src.exists():
        raise FileNotFoundError(f"No backup named {file_name} in {BACKUPS_DIR}")
    dst = sqlite_path(database_url)
    if dst is None:
        raise RuntimeError("Restore works for SQLite databases only.")
    if dst.exists():
        create_backup("pre-restore", keep=5, database_url=database_url)
    shutil.copyfile(src, dst)
    return dst


def _main(argv: list[str]) -> int:
    cmd = argv[1] if len(argv) > 1 else "list"
    if cmd == "list":
        for b in list_backups():
            print(f"{b['created_at']}  {b['size_kb']:>9} KB  {b['file']}")
        return 0
    if cmd == "create":
        made = create_backup("manual")
        print(made or "Not a SQLite database: use your database provider's backups.")
        return 0
    if cmd == "restore" and len(argv) > 2:
        print(f"Restored {argv[2]} into {restore_backup(argv[2])}. Start the app again.")
        return 0
    print(__doc__)
    return 1


if __name__ == "__main__":
    sys.exit(_main(sys.argv))
