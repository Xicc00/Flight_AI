"""Versioned schema changes for databases created by an earlier version.

`Base.metadata.create_all` creates missing tables but never changes existing ones, so a new column
needs a migration here. Each migration has an id, runs once, and is recorded in the table
`schema_migrations`. Every step checks the current schema first, so it is safe on new databases
(where create_all already made the column) and on old ones. SQLite databases are backed up before
the first pending migration runs.

To add a change: append (id, function) to MIGRATIONS. Never edit or reorder an applied one.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Callable

from sqlalchemy import inspect, text
from sqlalchemy.engine import Connection, Engine


def _add_column(table: str, column: str, ddl_type: str) -> Callable[[Connection], None]:
    def step(conn: Connection) -> None:
        cols = {c["name"] for c in inspect(conn).get_columns(table)}
        if column not in cols:
            conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {ddl_type}"))

    return step


MIGRATIONS: list[tuple[str, Callable[[Connection], None]]] = [
    ("2026-12-07-01-experiments-agent-run-id", _add_column("experiments", "agent_run_id", "INTEGER")),
    ("2026-12-07-02-workspaces-hours-per-report", _add_column("workspaces", "hours_per_report", "FLOAT DEFAULT 3.0")),
    ("2026-12-07-03-workspaces-staff-cost", _add_column("workspaces", "staff_cost_per_hour", "FLOAT DEFAULT 25.0")),
    ("2026-12-07-04-workspaces-action-settings", _add_column("workspaces", "action_settings_json", "TEXT")),
]


def run_migrations(engine: Engine) -> list[str]:
    """Applies pending migrations. Returns the ids that ran."""
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE IF NOT EXISTS schema_migrations (id VARCHAR(128) PRIMARY KEY, applied_at VARCHAR(40))"))
        done = {row[0] for row in conn.execute(text("SELECT id FROM schema_migrations"))}
    pending = [(mid, fn) for mid, fn in MIGRATIONS if mid not in done]
    if not pending:
        return []

    if engine.url.get_backend_name() == "sqlite":
        from .backup import create_backup

        try:
            create_backup("pre-migration", keep=5, database_url=str(engine.url))
        except Exception:
            pass  # a failed backup must not stop the app from starting

    applied = []
    for mid, fn in pending:
        with engine.begin() as conn:
            fn(conn)
            conn.execute(
                text("INSERT INTO schema_migrations (id, applied_at) VALUES (:id, :at)"),
                {"id": mid, "at": datetime.now(timezone.utc).isoformat(timespec="seconds")},
            )
        applied.append(mid)
    return applied
