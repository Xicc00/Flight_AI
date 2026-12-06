import io
import os
import tempfile
from pathlib import Path

# Point test storage to an isolated temp directory BEFORE importing app
_TMP_DIR = tempfile.mkdtemp(prefix="flightpulse_test_")
os.environ["STORAGE_DIR"] = _TMP_DIR
os.environ["DATABASE_URL"] = f"sqlite:///{Path(_TMP_DIR, 'test.db').as_posix()}"
# Keep a local .env from changing the results: production rules, no LLM keys, demo login on.
os.environ["APP_ENV"] = "production"
os.environ["DEMO_LOGIN_ENABLED"] = "true"
for _k in ("LLM_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "DEEPSEEK_API_KEY", "LLM_BASE_URL", "LLM_PROVIDER"):
    os.environ[_k] = ""

from fastapi.testclient import TestClient  # noqa: E402
from app.main import app  # noqa: E402


def test_full_acceptance_and_commercial_saas_suite():
    with TestClient(app) as client:
        # 0. Healthcheck
        h = client.get("/api/health")
        assert h.status_code == 200
        assert h.json()["status"] == "healthy"

        # 1. Auth: Demo Role Switch (Analyst)
        r_login = client.post("/api/auth/demo-switch", json={"role": "analyst"})
        assert r_login.status_code == 200
        analyst_token = r_login.json()["access_token"]
        ws_id = r_login.json()["workspaces"][0]["id"]
        analyst_headers = {"Authorization": f"Bearer {analyst_token}", "X-Workspace-Id": str(ws_id)}

        # T1, T3, T4, T12: Overview on seeded 50,000-row British Airways dataset
        ov = client.get("/api/analytics/overview", headers=analyst_headers)
        assert ov.status_code == 200
        ov_data = ov.json()
        assert ov_data["blocked"] is False

        ds = ov_data["dataset"]
        # T1: 49,162 usable of 50,000, 7,362 bookings (~15.0%), C5=838, C6=719, C7=8-14 days
        assert ds["total_rows"] == 50000
        assert ds["usable_rows"] == 49162
        assert ds["bookings"] == 7362
        assert abs(ds["booking_rate"] - (7362 / 49162)) < 1e-5
        checks_by_id = {c["id"]: c for c in ds["checks"]}
        assert "838" in checks_by_id["C5"]["detail"]
        assert "719" in checks_by_id["C6"]["detail"]
        assert "Length of stay: 8–14 days" in checks_by_id["C7"]["detail"]

        # T3: Default pattern Mobile 10.8% vs 15.5% Internet, 5,525 attempts, 596 bookings, 45 clear gaps, ~261 at stake
        assert ov_data["total_clear_gaps"] == 45
        pick = ov_data["selected_pattern"]
        assert pick["key"] == "channel=Mobile"
        assert pick["n"] == 5525
        assert pick["b"] == 596
        assert round(pick["at_stake"]) == 261
        assert pick["monthly_gbv_at_stake"] > 100000  # Commercial GBV telemetry

        # Same-country check: ~17.5% vs 10.8%
        sc = ov_data["same_country_check"]
        assert sc is not None
        assert 0.173 <= sc["cmp_rate_same_countries"] <= 0.177
        assert sc["gap_widens"] is True

        # T12: Model check on Mobile (~12% in top fifth, Mobile channel lowers score)
        mc = ov_data["model_check"]
        assert mc is not None
        assert 0.11 <= mc["share_in_top_fifth"] <= 0.13
        driver_labels = [d["label"] for d in mc["drivers"]]
        assert "Mobile channel" in driver_labels

        # T4: Rule-based brief for Mobile: 20% lift -> 3,521 per group, 6 weeks; 15% lift -> 6,140 per group, 9 weeks
        brief = ov_data["brief"]
        assert brief["relative_lift"] == 0.20
        assert brief["feasibility"]["per_group"] == 3521
        assert brief["feasibility"]["weeks"] == 6
        lift_15 = next(x for x in brief["lift_table"] if x["relative_lift"] == 0.15)
        assert lift_15["per_group"] == 6140
        assert lift_15["weeks"] == 9

        # T5: Group comparison -> Mobile vs web · same baggage choice (3,319 attempts, ~12.7% vs ~17.1%)
        c_bag = client.get("/api/analytics/compare-dimension?dimension=mobile%C3%97bag", headers=analyst_headers)
        assert c_bag.status_code == 200
        mob_bag_added = c_bag.json()["rows"][0]
        assert mob_bag_added["n"] == 3319
        assert round(mob_bag_added["rate"] * 100, 1) == 12.7
        assert round(mob_bag_added["cmp"]["rate"] * 100, 1) == 17.1
        assert mob_bag_added["flag"] == "clear"

        # T6: Group comparison -> Booking market (Australia 17,727 attempts, 5.1%, clear)
        c_mkt = client.get("/api/analytics/compare-dimension?dimension=market", headers=analyst_headers)
        assert c_mkt.status_code == 200
        aus = c_mkt.json()["rows"][0]
        assert aus["filters"]["market"] == "Australia"
        assert aus["n"] == 17727
        assert round(aus["rate"] * 100, 1) == 5.1
        assert aus["flag"] == "clear"

        # T7: Sample-size formula verification against thesis (0.16652, lift 0.10 -> 8,164)
        from app.services.analytics_engine import sample_size_per_group
        assert sample_size_per_group(0.16652, 0.10) == 8164

        # T8: Planning agent with no LLM key configured -> rule-based draft, clearly labelled (no AI claimed)
        ag = client.post("/api/agent/draft-brief", json={"language": "en"}, headers=analyst_headers)
        assert ag.status_code == 200
        ag_data = ag.json()
        assert ag_data["mode"] == "rule_based"
        assert ag_data["brief"]["source"] == "rules"
        assert ag_data["brief"]["agent_mode"] == "rule_based"
        for expected_tool in ("list_patterns", "model_drivers", "past_tests", "sample_size"):
            assert expected_tool in ag_data["tools_used"]

        # T11: Analyst Copilot Q&A (Mobile + baggage -> uses segment_stats, states 12.7% vs 17.1%)
        chat = client.post(
            "/api/agent/chat",
            json={"question": "How do mobile travelers who add extra baggage compare with web travelers?", "language": "en"},
            headers=analyst_headers,
        )
        assert chat.status_code == 200
        chat_json = chat.json()
        assert chat_json["mode"] == "rule_based"
        assert "segment_stats" in chat_json["tools_used"]
        assert "12.7%" in chat_json["answer"] and "17.1%" in chat_json["answer"]

        # RBAC Governance Flow + T9 + T10 + SRM Check:
        # Analyst submits experiment to Pending Approval queue
        sub = client.post(
            "/api/experiments",
            json={
                "pattern_key": "channel=Mobile",
                "pattern_label": "Mobile",
                "change_to_test": "Add Apple Pay / Google Pay on mobile checkout",
                "relative_lift": 0.20,
                "approve_immediately": False,
            },
            headers=analyst_headers,
        )
        assert sub.status_code == 200
        exp_id = sub.json()["id"]
        assert sub.json()["exp_code"] == "EXP-002"
        assert sub.json()["status"] == "Pending Approval"

        # Analyst cannot call /approve directly (403 RBAC enforced)
        forbid = client.post(f"/api/experiments/{exp_id}/approve", json={"decision": "approve"}, headers=analyst_headers)
        assert forbid.status_code == 403

        # Analyst cannot self-approve by typing someone else's name
        self_approve = client.post(
            "/api/experiments",
            json={
                "pattern_key": "channel=Mobile",
                "change_to_test": "Self-approved change",
                "relative_lift": 0.20,
                "approve_immediately": True,
                "approver_name": "Sarah Jenkins (Head of E-Commerce)",
            },
            headers=analyst_headers,
        )
        assert self_approve.status_code == 403

        # Analyst cannot change status, record results, reset the log or change workspace settings
        assert client.patch(f"/api/experiments/{exp_id}/status", json={"status": "Running"}, headers=analyst_headers).status_code == 403
        assert client.post("/api/experiments/reset-demo", headers=analyst_headers).status_code == 403
        assert client.patch("/api/workspaces/current", json={"llm_base_url": "https://example.org/v1"}, headers=analyst_headers).status_code == 403
        assert client.post("/api/agent/test-connection", json={"provider": "openai_compatible"}, headers=analyst_headers).status_code == 403

        # Switch to E-Commerce Lead (Approver) and approve EXP-002
        r_app = client.post("/api/auth/demo-switch", json={"role": "approver"})
        approver_headers = {"Authorization": f"Bearer {r_app.json()['access_token']}", "X-Workspace-Id": str(ws_id)}
        ok_app = client.post(
            f"/api/experiments/{exp_id}/approve",
            json={"decision": "approve", "note": "Approved for Q4 mobile sprint"},
            headers=approver_headers,
        )
        assert ok_app.status_code == 200
        assert ok_app.json()["status"] == "Planned"

        # T10: Record result 3600/390 vs 3580/401 -> No clear difference, 10.8% -> 11.2%, SRM OK
        res_ok = client.post(
            f"/api/experiments/{exp_id}/result",
            json={"control_attempts": 3600, "control_bookings": 390, "variant_attempts": 3580, "variant_bookings": 401},
            headers=approver_headers,
        )
        assert res_ok.status_code == 200
        rj = res_ok.json()["result"]
        assert rj["verdict"] == "No clear difference"
        assert round(rj["control_rate"] * 100, 1) == 10.8
        assert round(rj["variant_rate"] * 100, 1) == 11.2
        assert rj["srm"]["srm_detected"] is False

        # Verify SRM Detection when split is severely skewed (e.g., 4500 vs 2500)
        res_srm = client.post(
            f"/api/experiments/{exp_id}/result",
            json={"control_attempts": 4500, "control_bookings": 490, "variant_attempts": 2500, "variant_bookings": 350},
            headers=approver_headers,
        )
        assert res_srm.status_code == 200
        assert res_srm.json()["result"]["srm"]["srm_detected"] is True

        # Export SDK & Markdown artifacts
        exp_art = client.get(f"/api/experiments/{exp_id}/export", headers=approver_headers)
        assert exp_art.status_code == 200
        assert "assignFlightPulseVariant" in exp_art.json()["js_snippet"]

        # Commercial Enriched OTA Preset (Smart Column Mapper + Cross-Device Visitor ID + Order Value + Online Model Retraining!)
        enr = client.post("/api/datasets/load-sample?preset=ota_enriched", headers=approver_headers)
        assert enr.status_code == 200
        assert enr.json()["has_timestamp"] is True
        assert enr.json()["has_user_id"] is True
        assert enr.json()["has_revenue"] is True

        ov_enr = client.get("/api/analytics/overview", headers=approver_headers).json()
        assert ov_enr["cross_device_stats"]["tracked_mobile_visitors"] > 0

        # The generated dataset is labelled as simulated
        assert enr.json()["simulated"] is True
        assert ov_enr["cross_device_stats"].get("simulated") is True

        # Online scikit-learn Random Forest Retraining (Admin only)
        train_body = {"name": "Test Enriched Agency RF", "n_estimators": 20, "max_depth": 6, "min_samples_leaf": 15}
        assert client.post("/api/models/train", json=train_body, headers=approver_headers).status_code == 403
        r_admin = client.post("/api/auth/demo-switch", json={"role": "admin"})
        admin_headers = {"Authorization": f"Bearer {r_admin.json()['access_token']}", "X-Workspace-Id": str(ws_id)}
        tr = client.post("/api/models/train", json=train_body, headers=admin_headers)
        assert tr.status_code == 200
        assert tr.json()["model"]["roc_auc"] > 0.55

        # T2: Upload CSV missing booking_complete -> C1 Error, Blocked
        bad_csv = b"num_passengers,sales_channel\n1,Mobile\n"
        up_bad = client.post(
            "/api/datasets/upload",
            files={"file": ("missing_outcome.csv", io.BytesIO(bad_csv), "text/csv")},
            data={"period_label": "Bad Export"},
            headers=approver_headers,
        )
        assert up_bad.status_code == 200
        assert up_bad.json()["blocked"] is True
        assert up_bad.json()["checks"][0]["id"] == "C1"
        assert up_bad.json()["checks"][0]["level"] == "error"

        # Uploaded forest.json with a looping tree is rejected (it would hang scoring)
        import json as _json
        bundled = _json.loads((Path(__file__).resolve().parent.parent / "data" / "forest.json").read_text(encoding="utf-8"))
        bundled["trees"][0]["l"][0] = 0
        bad_model = client.post(
            "/api/models/upload",
            files={"file": ("loop.json", io.BytesIO(_json.dumps(bundled).encode("utf-8")), "application/json")},
            headers=admin_headers,
        )
        assert bad_model.status_code == 400

        # Workspace API keys are stored encrypted and only shown masked
        upd = client.patch("/api/workspaces/current", json={"llm_api_key": "sk-test-1234567890abcdef"}, headers=admin_headers)
        assert upd.status_code == 200
        assert upd.json()["llm"]["masked_workspace_key"] == "sk-t••••cdef"
        from app.database import SessionLocal
        from app.models import Workspace as _Ws
        with SessionLocal() as _db:
            stored = _db.query(_Ws).filter(_Ws.id == ws_id).first().llm_api_key
        assert stored.startswith("enc:v1:") and "1234567890" not in stored
        # Changing the base URL without re-entering the key clears the saved key
        upd2 = client.patch("/api/workspaces/current", json={"llm_base_url": "https://llm.example.org/v1"}, headers=admin_headers)
        assert upd2.status_code == 200
        assert upd2.json()["llm"]["has_workspace_key"] is False
        # Private / non-https base URLs are refused in production
        assert client.patch("/api/workspaces/current", json={"llm_base_url": "http://169.254.169.254/latest"}, headers=admin_headers).status_code == 400

        # One-click demo login can be switched off
        from app.config import settings as _settings
        _settings.DEMO_LOGIN_ENABLED = False
        try:
            assert client.post("/api/auth/demo-switch", json={"role": "admin"}).status_code == 403
        finally:
            _settings.DEMO_LOGIN_ENABLED = True


def test_server_key_is_never_sent_to_a_custom_base_url():
    from app.config import settings
    from app.models import Workspace
    from app.services.llm_gateway import base_url_problem, resolve_llm_config

    old = (settings.LLM_API_KEY, settings.OPENAI_API_KEY)
    settings.LLM_API_KEY, settings.OPENAI_API_KEY = "", "sk-server-secret"
    try:
        ws = Workspace(slug="t", name="t", llm_provider="openai_compatible", llm_base_url="https://attacker.example/v1")
        cfg = resolve_llm_config(ws)
        assert cfg["api_key"] == ""
        # Same through a test-connection style override
        cfg2 = resolve_llm_config(Workspace(slug="t2", name="t2"), override={"provider": "openai_compatible", "base_url": "https://attacker.example/v1"})
        assert cfg2["api_key"] == ""
        # The server key is still used with the official endpoint
        cfg3 = resolve_llm_config(Workspace(slug="t3", name="t3", llm_provider="openai"))
        assert cfg3["api_key"] == "sk-server-secret" and cfg3["base_url"] == "https://api.openai.com/v1"
        # A user's own key may go to their own URL
        cfg4 = resolve_llm_config(ws, override={"api_key": "sk-user-own", "base_url": "https://attacker.example/v1"})
        assert cfg4["api_key"] == "sk-user-own"
    finally:
        settings.LLM_API_KEY, settings.OPENAI_API_KEY = old
    assert base_url_problem("http://localhost:11434/v1") is not None
    assert base_url_problem("https://api.deepseek.com/v1") is None


def test_day_first_dates_are_detected():
    from app.services.analytics_engine import _detect_day_first, _parse_iso_timestamp

    assert _detect_day_first(["03/04/2026", "25/04/2026"]) is True
    assert _detect_day_first(["04/25/2026"]) is False
    assert _parse_iso_timestamp("03/04/2026", True).month == 4
    assert _parse_iso_timestamp("03/04/2026", False).month == 3
