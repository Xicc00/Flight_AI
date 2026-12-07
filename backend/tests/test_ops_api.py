"""API tests for the features added for a public pilot: agent run history, pilot metrics, model
health, weekly reports, limits, admin tasks, demo reset and schema migrations."""

import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from app.services.guards import login_throttle, register_window


def _login(client: TestClient, role: str) -> dict:
    r = client.post("/api/auth/demo-switch", json={"role": role})
    assert r.status_code == 200
    body = r.json()
    return {"Authorization": f"Bearer {body['access_token']}", "X-Workspace-Id": str(body["workspaces"][0]["id"])}


@pytest.fixture(scope="module", autouse=True)
def _fresh_demo_workspace():
    """Other test modules leave the demo workspace on a broken upload; start from the first-start state."""
    with TestClient(app) as client:
        admin = _login(client, "admin")
        assert client.post("/api/admin/demo-reset", headers=admin).status_code == 200
    yield


def test_agent_runs_are_recorded_and_linked_to_experiments():
    with TestClient(app) as client:
        analyst = _login(client, "analyst")
        ag = client.post("/api/agent/draft-brief", json={"language": "en"}, headers=analyst)
        assert ag.status_code == 200
        run_id = ag.json()["run_id"]
        assert ag.json()["brief"]["run_id"] == run_id and ag.json()["ai_limited"] is False

        sub = client.post(
            "/api/experiments",
            json={
                "pattern_key": "channel=Mobile",
                "pattern_label": "Mobile",
                "change_to_test": "Show wallet payment first on mobile checkout",
                "relative_lift": 0.20,
                "agent_run_id": run_id,
                # Made-up priorities from the browser are ignored; the server scores ICE from the evidence
                "ice_impact": 10,
                "ice_confidence": 10,
                "ice_ease": 10,
            },
            headers=analyst,
        )
        assert sub.status_code == 200
        exp = sub.json()
        assert exp["agent_run_id"] == run_id
        assert exp["ice"]["score"] < 10 and exp["ice"]["confidence"] <= 9.5

        # A run id from nowhere is not linked
        other = client.post(
            "/api/experiments",
            json={"pattern_key": "channel=Mobile", "change_to_test": "x", "relative_lift": 0.2, "agent_run_id": 999999},
            headers=analyst,
        )
        assert other.status_code == 200 and other.json()["agent_run_id"] is None

        m = client.get("/api/metrics/pilot", headers=analyst)
        assert m.status_code == 200
        data = m.json()
        assert data["agent"]["drafts"] >= 1 and data["agent"]["drafts_logged_as_experiments"] >= 1
        assert data["example_entries_excluded"] >= 1  # EXP-001 is an example, not pilot evidence
        assert data["ai_usage"]["user_hour_limit"] == settings.AI_USER_HOURLY_LIMIT
        assert client.get("/api/agent/usage", headers=analyst).status_code == 200


def test_pilot_settings_need_admin():
    with TestClient(app) as client:
        analyst = _login(client, "analyst")
        admin = _login(client, "admin")
        assert client.patch("/api/workspaces/current", json={"hours_per_report": 5}, headers=analyst).status_code == 403
        ok = client.patch("/api/workspaces/current", json={"hours_per_report": 5, "staff_cost_per_hour": 30}, headers=admin)
        assert ok.status_code == 200
        assert client.patch("/api/workspaces/current", json={"hours_per_report": 500}, headers=admin).status_code == 400
        ts = client.get("/api/metrics/pilot", headers=admin).json()["time_saved"]
        assert ts["hours_per_report"] == 5 and ts["staff_cost_per_hour"] == 30


def test_model_health():
    with TestClient(app) as client:
        analyst = _login(client, "analyst")
        r = client.get("/api/metrics/model-health", headers=analyst)
        assert r.status_code == 200
        data = r.json()
        assert data["available"] is True
        assert 0.5 < data["current"]["auc"] <= 1.0
        assert data["verdict"]["level"] in {"in_sample", "healthy", "watch", "retrain"}
        if data["same_data_as_training"]:
            assert data["verdict"]["level"] == "in_sample" and data["drift"] == []


def test_weekly_reports_current_saved_and_scheduled():
    from app.services import jobs

    with TestClient(app) as client:
        analyst = _login(client, "analyst")
        cur = client.get("/api/reports/current.html", headers=analyst)
        assert cur.status_code == 200 and "Weekly win-back &amp; conversion report" in cur.text
        assert "Win-back plan" in cur.text and "Checkout pattern to verify" in cur.text
        bag = client.get("/api/reports/current.html", params={"pattern_key": "bag=Not added"}, headers=analyst)
        assert bag.status_code == 200 and "Extra baggage" in bag.text

        saved = client.post("/api/reports", headers=analyst)
        assert saved.status_code == 200
        rid = saved.json()["id"]
        listed = client.get("/api/reports", headers=analyst).json()
        assert any(r["id"] == rid for r in listed)
        page = client.get(f"/api/reports/{rid}.html", headers=analyst)
        assert page.status_code == 200 and saved.json()["week_label"] in page.text
        assert client.get("/api/reports/999999.html", headers=analyst).status_code == 404

        # The scheduled job saves one report per workspace that has data
        assert jobs._job_weekly_report().endswith("report(s)")
        assert len(client.get("/api/reports", headers=analyst).json()) >= 2

        m = client.get("/api/metrics/pilot", headers=analyst).json()
        assert m["time_saved"]["report_weeks"] >= 1


def test_login_is_throttled_after_repeated_failures():
    email = "nobody-throttle@example.com"
    try:
        with TestClient(app) as client:
            for _ in range(settings.LOGIN_MAX_FAILS_ACCOUNT):
                r = client.post("/api/auth/login", json={"email": email, "password": "wrong-password"})
                assert r.status_code == 401
            blocked = client.post("/api/auth/login", json={"email": email, "password": "wrong-password"})
            assert blocked.status_code == 429
            assert int(blocked.headers["Retry-After"]) > 0
    finally:
        login_throttle._fails.clear(f"acct:{email}")
        login_throttle._fails.clear("ip:testclient")


def test_registration_is_limited_per_address():
    old = settings.REGISTER_MAX_PER_IP_HOUR
    settings.REGISTER_MAX_PER_IP_HOUR = 2
    hdr = {"X-Forwarded-For": "198.51.100.23"}
    try:
        with TestClient(app) as client:
            for i in range(2):
                r = client.post(
                    "/api/auth/register",
                    json={"email": f"limit{i}@example.com", "password": "secret123", "full_name": f"User {i}"},
                    headers=hdr,
                )
                assert r.status_code == 200, r.text
            r = client.post(
                "/api/auth/register",
                json={"email": "limit9@example.com", "password": "secret123", "full_name": "User 9"},
                headers=hdr,
            )
            assert r.status_code == 429
    finally:
        settings.REGISTER_MAX_PER_IP_HOUR = old
        register_window.clear("register:198.51.100.23")


def test_ai_limit_falls_back_to_rules():
    """With a key configured but the allowance used up, the agent gives the rule-based draft and says why."""
    from app.services import guards, llm_gateway

    old_key, old_guard = settings.GEMINI_API_KEY, llm_gateway.ai_guard
    settings.GEMINI_API_KEY = "test-key-never-used"
    llm_gateway.ai_guard = guards.AIUsageGuard(hourly_per_user=0, daily_total=1)
    llm_gateway.ai_guard._day = llm_gateway.ai_guard._today()
    llm_gateway.ai_guard._day_count = 1  # daily allowance already used
    try:
        with TestClient(app) as client:
            admin = _login(client, "admin")
            # Use the server's Gemini key (no workspace key) so the limit, not a missing key, decides
            assert client.patch(
                "/api/workspaces/current", json={"llm_provider": "gemini", "llm_api_key": "", "llm_base_url": "", "llm_model": ""}, headers=admin
            ).status_code == 200
            analyst = _login(client, "analyst")
            r = client.post("/api/agent/draft-brief", json={"language": "en"}, headers=analyst)
            assert r.status_code == 200
            body = r.json()
            assert body["ai_limited"] is True and body["mode"] == "rule_based"
            assert "daily AI limit" in (body.get("llm_error") or "")
    finally:
        settings.GEMINI_API_KEY = old_key
        llm_gateway.ai_guard = old_guard


def test_admin_backups_and_jobs():
    with TestClient(app) as client:
        admin = _login(client, "admin")
        analyst = _login(client, "analyst")
        assert client.post("/api/admin/backups", headers=analyst).status_code == 403
        made = client.post("/api/admin/backups", headers=admin)
        assert made.status_code == 200
        listed = client.get("/api/admin/backups", headers=admin).json()
        assert listed["database"] == "sqlite"
        assert any(b["file"] == made.json()["file"] for b in listed["backups"])
        jobs_status = client.get("/api/admin/jobs", headers=admin).json()
        assert jobs_status["enabled"] is False and set(jobs_status["jobs"]) == {"backup", "demo_uploads", "demo_reset", "weekly_report"}


def test_migrations_upgrade_an_old_database():
    from sqlalchemy import create_engine, inspect, text

    from app.services.migrations import MIGRATIONS, run_migrations

    db_file = Path(tempfile.mkdtemp(prefix="fp_mig_")) / "old.db"
    engine = create_engine(f"sqlite:///{db_file.as_posix()}")
    with engine.begin() as conn:  # schema of the previous release (only the columns that matter here)
        conn.execute(text("CREATE TABLE experiments (id INTEGER PRIMARY KEY, exp_code VARCHAR(20))"))
        conn.execute(text("CREATE TABLE workspaces (id INTEGER PRIMARY KEY, name VARCHAR(200))"))
        conn.execute(text("INSERT INTO workspaces (id, name) VALUES (1, 'Old')"))

    applied = run_migrations(engine)
    assert applied == [mid for mid, _ in MIGRATIONS]
    insp = inspect(engine)
    assert "agent_run_id" in {c["name"] for c in insp.get_columns("experiments")}
    ws_cols = {c["name"] for c in insp.get_columns("workspaces")}
    assert {"hours_per_report", "staff_cost_per_hour"} <= ws_cols
    with engine.begin() as conn:
        assert conn.execute(text("SELECT hours_per_report FROM workspaces WHERE id = 1")).scalar() == 3.0
    assert run_migrations(engine) == []  # runs once
    engine.dispose()


def test_demo_reset_restores_the_public_demo():
    """Runs last: it wipes what the other tests created in the demo workspace."""
    with TestClient(app) as client:
        analyst = _login(client, "analyst")
        admin = _login(client, "admin")
        assert client.post("/api/admin/demo-reset", headers=analyst).status_code == 403
        r = client.post("/api/admin/demo-reset", headers=admin)
        assert r.status_code == 200 and r.json()["reset"] is True
        exps = client.get("/api/experiments", headers=admin).json()
        assert [e["exp_code"] for e in exps] == ["EXP-001"]
        camps = client.get("/api/actions/campaigns", headers=admin).json()
        assert [c["code"] for c in camps] == ["CMP-001"] and camps[0]["is_demo"] is True
        assert client.get("/api/reports", headers=admin).json() == []
        ws = client.get("/api/workspaces/current", headers=admin).json()
        assert ws["hours_per_report"] == 3.0
        ov = client.get("/api/analytics/overview", headers=analyst).json()
        assert ov["dataset"]["usable_rows"] == 49162
