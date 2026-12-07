"""API tests for the main line: booking chance and reasons, what-if, the win-back plan, the AI
briefing (rule-based without a key), campaigns with hold-out groups, and scoring a new file."""

import csv
import io

import pytest
from fastapi.testclient import TestClient

from app.main import app


def _login(client: TestClient, role: str) -> dict:
    r = client.post("/api/auth/demo-switch", json={"role": role})
    assert r.status_code == 200
    body = r.json()
    return {"Authorization": f"Bearer {body['access_token']}", "X-Workspace-Id": str(body["workspaces"][0]["id"])}


@pytest.fixture(scope="module", autouse=True)
def _fresh_demo_workspace():
    with TestClient(app) as client:
        admin = _login(client, "admin")
        assert client.post("/api/admin/demo-reset", headers=admin).status_code == 200
    yield


def test_prediction_overview_and_attempt_reasons():
    with TestClient(app) as client:
        analyst = _login(client, "analyst")
        ov = client.get("/api/predict/overview", headers=analyst)
        assert ov.status_code == 200, ov.text
        o = ov.json()
        assert o["in_sample"] is True  # the bundled model was trained on the bundled export
        assert len(o["calibration"]["bins"]) == 10 and o["calibration"]["ece"] < 0.02
        assert o["gains"][4]["share_bookings"] > 0.4
        assert o["abandoned"]["attempts"] == 49162 - 7362
        assert {e["factor"] for e in o["effects"]} >= {"route", "market", "lead", "channel", "bag"}

        ex = client.get("/api/predict/examples", headers=analyst).json()
        kinds = [e["kind"] for e in ex]
        assert kinds == ["likely_buyer_left", "borderline", "unlikely", "booked"]
        assert ex[0]["chance"] >= ex[1]["chance"] >= ex[2]["chance"]

        a = client.get(f"/api/predict/attempt/{ex[0]['idx']}", headers=analyst).json()
        assert a["booked"] == 0 and len(a["reasons"]) == 13
        assert abs(sum(r["effect"] for r in a["reasons"]) + a["other"] - (a["chance"] - a["typical_chance"])) < 0.002
        assert len(a["actions"]["options"]) == 3 and sum(1 for x in a["actions"]["options"] if x["best"]) == 1
        assert client.get("/api/predict/attempt/999999", headers=analyst).status_code == 404

        # What-if: the same attempt gives the same chance; adding/removing baggage changes it
        same = client.post("/api/predict/what-if", json={"attempt": a["attempt"], "base_idx": a["idx"]}, headers=analyst).json()
        assert abs(same["chance"] - a["chance"]) < 1e-3 and same["base_chance"] == a["chance"]
        changed = dict(a["attempt"], bag=1 - a["attempt"]["bag"], lead=3)
        moved = client.post("/api/predict/what-if", json={"attempt": changed}, headers=analyst).json()
        assert moved["chance"] != same["chance"]
        bad = client.post("/api/predict/what-if", json={"attempt": dict(a["attempt"], channel="Fax")}, headers=analyst)
        assert bad.status_code == 400


def test_winback_plan_and_settings():
    with TestClient(app) as client:
        analyst = _login(client, "analyst")
        admin = _login(client, "admin")
        r = client.get("/api/actions/plan", headers=analyst)
        assert r.status_code == 200, r.text
        p = r.json()
        s = p["summary"]
        assert s["candidates"] == 41800 and s["contacts"] > 1000
        assert set(s["by_action"]) == {"reminder", "price_lock", "agent_call"}
        assert s["by_action"]["agent_call"]["contacts"] <= p["economics"]["call_capacity"] * s["days"]
        assert len(p["rows"]) == 50 and p["rows"][0]["rank"] == 1
        assert all(p["rows"][i]["expected_gain"] >= p["rows"][i + 1]["expected_gain"] for i in range(49))
        assert p["rows"][0]["reasons"] and p["values"]["source"] == "assumption"

        rem = client.get("/api/actions/plan", params={"action": "reminder", "start": 50, "limit": 20}, headers=analyst).json()
        assert rem["rows"][0]["rank"] == 51 and all(x["action"] == "reminder" for x in rem["rows"])

        # Only an Admin changes the economics; switching reminders off removes them from the plan
        assert client.patch("/api/actions/settings", json={"call_capacity": 5}, headers=analyst).status_code == 403
        assert client.patch("/api/actions/settings", json={"holdout_pct": 0.9}, headers=admin).status_code == 400
        ok = client.patch("/api/actions/settings", json={"actions": {"reminder": {"effectiveness": 0}}}, headers=admin)
        assert ok.status_code == 200
        off = client.get("/api/actions/plan", headers=analyst).json()["summary"]
        assert off["by_action"]["reminder"]["contacts"] == 0
        client.patch("/api/actions/settings", json={"actions": {"reminder": {"effectiveness": 0.05}}}, headers=admin)


def test_agent_briefing_campaign_lifecycle_and_learning():
    with TestClient(app) as client:
        analyst = _login(client, "analyst")
        approver = _login(client, "approver")
        admin = _login(client, "admin")

        ag = client.post("/api/actions/agent", json={"language": "en"}, headers=analyst)
        assert ag.status_code == 200, ag.text
        a = ag.json()
        assert a["mode"] == "rule_based" and a["briefing"] and a["run_id"]
        assert set(a["messages"]) == {"reminder", "price_lock", "agent_call"}
        assert {"get_plan_summary", "get_group_profile", "get_campaign_results"} <= set(a["tools_used"])
        assert a["profiles"]["agent_call"]["attempts"] > 0
        zh = client.post("/api/actions/agent", json={"language": "zh"}, headers=analyst).json()
        assert "挽回" in zh["briefing"] or "跟进" in zh["briefing"]

        # Analyst prepares the campaign; it waits for approval
        assert client.post("/api/actions/campaigns", json={"approve_immediately": True}, headers=analyst).status_code == 403
        c = client.post(
            "/api/actions/campaigns",
            json={"name": "Week 50 win-back", "agent_run_id": a["run_id"], "messages": a["messages"]},
            headers=analyst,
        )
        assert c.status_code == 200, c.text
        camp = c.json()
        assert camp["code"] == "CMP-002" and camp["status"] == "Pending approval" and camp["agent_run_id"] == a["run_id"]
        total = camp["summary"]["contacts"] + camp["summary"]["holdout"]
        assert abs(camp["summary"]["holdout"] / total - 0.10) < 0.01

        assert client.post(f"/api/actions/campaigns/{camp['id']}/approve", json={"decision": "approve"}, headers=analyst).status_code == 403
        assert client.post(f"/api/actions/campaigns/{camp['id']}/results", json={"results": {}}, headers=approver).status_code == 400
        run = client.post(f"/api/actions/campaigns/{camp['id']}/approve", json={"decision": "approve"}, headers=approver).json()
        assert run["status"] == "Running"

        # The exported list marks the hold-out group and carries the messages for the contacted group
        exp = client.get(f"/api/actions/campaigns/{camp['id']}/export.csv", headers=analyst)
        assert exp.status_code == 200
        rows = list(csv.DictReader(io.StringIO(exp.content.decode("utf-8-sig"))))
        assert len(rows) == total
        assert sum(1 for r in rows if r["group"] == "holdout") == camp["summary"]["holdout"]
        assert all(r["message_subject"] == "" for r in rows if r["group"] == "holdout")
        assert any(r["message_subject"] for r in rows if r["group"] == "contact")

        # Record outcomes: reminders clearly helped, calls had a tiny hold-out
        ba = camp["summary"]["by_action"]
        res = {
            "reminder": {
                "contacted_booked": int(ba["reminder"]["contacts"] * 0.03),
                "holdout_booked": int(ba["reminder"]["holdout"] * 0.01),
            },
            "agent_call": {"contacted_booked": int(ba["agent_call"]["contacts"] * 0.12), "holdout_booked": 0},
        }
        rec = client.post(f"/api/actions/campaigns/{camp['id']}/results", json={"results": res}, headers=approver)
        assert rec.status_code == 200, rec.text
        m = rec.json()["measured"]
        assert rec.json()["status"] == "Finished"
        assert m["by_action"]["reminder"]["verdict"] == "worked" and m["incremental_bookings"] > 0
        bad = client.post(
            f"/api/actions/campaigns/{camp['id']}/results",
            json={"results": {"reminder": {"contacted_booked": 10**7, "holdout_booked": 0}}},
            headers=approver,
        )
        assert bad.status_code == 400

        # Measured rates replace the assumption (Admin only)
        assert client.post(f"/api/actions/campaigns/{camp['id']}/apply-learning", headers=approver).status_code == 403
        learn = client.post(f"/api/actions/campaigns/{camp['id']}/apply-learning", headers=admin)
        assert learn.status_code == 200, learn.text
        assert learn.json()["economics"]["actions"]["reminder"]["source"] == "measured in CMP-002"

        # The example campaign is labelled and cannot be edited or used for learning
        camps = client.get("/api/actions/campaigns", headers=analyst).json()
        example = next(x for x in camps if x["code"] == "CMP-001")
        assert example["is_demo"] is True and example["measured"]["by_action"]["reminder"]["verdict"] == "worked"
        assert client.post(f"/api/actions/campaigns/{example['id']}/results", json={"results": res}, headers=approver).status_code == 400
        assert client.post(f"/api/actions/campaigns/{example['id']}/apply-learning", headers=admin).status_code == 400

        # Pilot metrics count the real campaign, not the example
        pm = client.get("/api/metrics/pilot", headers=analyst).json()
        assert pm["campaigns"]["logged"] == 1 and pm["campaigns"]["finished"] == 1
        assert pm["campaigns"]["incremental_bookings"] > 0 and "reminder" in pm["campaigns"]["worked_actions"]
        assert pm["agent"]["drafts_logged_as_experiments"] >= 1

        # The weekly report leads with the win-back plan and the last measured campaign
        html = client.get("/api/reports/current.html", headers=analyst).text
        assert "Win-back plan" in html and "CMP-002" in html


def test_score_open_attempts_file():
    with TestClient(app) as client:
        analyst = _login(client, "analyst")
        s = client.post("/api/predict/score-file", params={"sample": "true"}, headers=analyst)
        assert s.status_code == 200, s.text
        d = s.json()
        assert d["usable_rows"] == 400 and d["has_outcome"] is False and d["quality"] is None
        assert d["plan"]["candidates"] == 400 and len(d["rows"]) == d["plan"]["contacts"]
        assert all(0 <= r["chance"] <= 1 for r in d["rows"])
        assert client.get("/api/predict/sample-open-attempts.csv", headers=analyst).status_code == 200

        # A file that does have outcomes is also scored, and the model is checked on it
        src = client.get("/api/predict/sample-open-attempts.csv", headers=analyst).content.decode("utf-8-sig").splitlines()
        lines = [src[0] + ",booking_complete"] + [ln + ("," + ("1" if i % 5 == 0 else "0")) for i, ln in enumerate(src[1:])]
        up = client.post(
            "/api/predict/score-file",
            files={"file": ("labelled.csv", "\n".join(lines).encode(), "text/csv")},
            headers=analyst,
        )
        assert up.status_code == 200, up.text
        assert up.json()["has_outcome"] is True and up.json()["quality"]["rows"] == 400

        bad = client.post("/api/predict/score-file", files={"file": ("x.csv", b"a,b\n1,2\n", "text/csv")}, headers=analyst)
        assert bad.status_code == 400


def test_analyst_chat_answers_prediction_questions():
    with TestClient(app) as client:
        analyst = _login(client, "analyst")
        ex = client.get("/api/predict/examples", headers=analyst).json()[0]
        r = client.post("/api/agent/chat", json={"question": f"Why is attempt #{ex['idx']} likely to book?", "language": "en"}, headers=analyst)
        assert r.status_code == 200
        body = r.json()
        assert "explain_attempt" in body["tools_used"] and f"#{ex['idx']}" in body["answer"]
        r2 = client.post("/api/agent/chat", json={"question": "哪些没完成的预订值得跟进？", "language": "zh"}, headers=analyst).json()
        assert "winback_plan" in r2["tools_used"] and "客服电话" in r2["answer"]

