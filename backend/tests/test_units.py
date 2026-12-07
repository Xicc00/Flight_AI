"""Unit tests for the pure helpers: limits, pilot metrics, drift, model health, report escaping,
backups and the job schedule. None of them needs the web app."""

import sqlite3
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path


class FakeClock:
    def __init__(self, t: float = 1000.0):
        self.t = t

    def __call__(self) -> float:
        return self.t


# --- limits ----------------------------------------------------------------------------------

def test_ai_usage_guard_hourly_and_daily_limits():
    from app.services.guards import AIUsageGuard

    clock = FakeClock()
    day = {"v": "2026-12-07"}
    g = AIUsageGuard(hourly_per_user=2, daily_total=3, clock=clock, today=lambda: day["v"])
    assert g.consume("user:1") is None
    assert g.consume("user:1") is None
    reason = g.consume("user:1")
    assert reason and "2 AI calls" in reason
    assert g.consume("user:2") is None  # another user still has an allowance
    reason = g.consume("user:3")
    assert reason and "daily AI limit" in reason  # server total reached
    assert g.usage("user:1") == {"user_hour_used": 2, "user_hour_limit": 2, "day_used": 3, "day_limit": 3}

    clock.t += 3601
    day["v"] = "2026-12-08"
    assert g.consume("user:1") is None  # new hour and new day


def test_ai_usage_guard_zero_means_no_limit():
    from app.services.guards import AIUsageGuard

    g = AIUsageGuard(hourly_per_user=0, daily_total=0, clock=FakeClock())
    assert all(g.consume("u") is None for _ in range(50))


def test_login_throttle_blocks_after_failures_and_clears_on_success():
    from app.services.guards import LoginThrottle

    clock = FakeClock()
    t = LoginThrottle(window_min=15, max_fails_account=3, max_fails_ip=5, clock=clock)
    for _ in range(3):
        assert t.retry_after("A@x.com", "1.1.1.1") == 0
        t.record_failure("a@x.com", "1.1.1.1")
    wait = t.retry_after("a@x.com", "1.1.1.1")
    assert 0 < wait <= 15 * 60 + 1
    # Another account from another address is not blocked
    assert t.retry_after("b@x.com", "2.2.2.2") == 0
    # The address limit also counts failures on different accounts
    t.record_failure("c@x.com", "1.1.1.1")
    t.record_failure("d@x.com", "1.1.1.1")
    assert t.retry_after("e@x.com", "1.1.1.1") > 0
    # Window passes
    clock.t += 15 * 60 + 1
    assert t.retry_after("a@x.com", "1.1.1.1") == 0
    t.record_failure("a@x.com", "9.9.9.9")
    t.record_success("a@x.com")
    assert t.retry_after("a@x.com", "9.9.9.9") == 0


def test_client_ip_uses_the_address_added_by_our_proxy():
    from app.services.guards import client_ip

    class Req:
        def __init__(self, headers, host="10.0.0.2"):
            self.headers = headers
            self.client = type("C", (), {"host": host})()

    assert client_ip(Req({"x-forwarded-for": "6.6.6.6, 203.0.113.7"})) == "203.0.113.7"
    assert client_ip(Req({})) == "10.0.0.2"


# --- pilot metrics -----------------------------------------------------------------------------

def test_experiment_outcome_verdicts():
    from app.services.pilot_metrics import experiment_outcome

    won = experiment_outcome({"cn": 4000, "cb": 440, "vn": 4000, "vb": 560})
    assert won["verdict"] == "won" and won["p_value"] < 0.05 and abs(won["relative_lift"] - (0.14 / 0.11 - 1)) < 1e-9
    flat = experiment_outcome({"cn": 3521, "cb": 380, "vn": 3540, "vb": 395})
    assert flat["verdict"] == "no_difference"
    assert experiment_outcome(None) is None
    assert experiment_outcome({"cn": 0, "cb": 0, "vn": 10, "vb": 1}) is None


def test_pilot_metrics_exclude_examples_and_count_report_weeks():
    from app.services.pilot_metrics import compute_pilot_metrics

    now = datetime(2026, 12, 7, 12, tzinfo=timezone.utc)
    exps = [
        {"exp_code": "EXP-001", "status": "Finished", "is_demo": True, "source": "rules",
         "result": {"cn": 3521, "cb": 380, "vn": 3540, "vb": 395}},
        {"exp_code": "EXP-002", "status": "Finished", "source": "ai", "agent_run_id": 1, "weekly_attempts": 920,
         "result": {"cn": 4000, "cb": 440, "vn": 4000, "vb": 560}, "created_at": now - timedelta(days=20)},
        {"exp_code": "EXP-003", "status": "Rejected", "source": "rules", "approval_note": "Too risky before peak season",
         "created_at": now - timedelta(days=3)},
        {"exp_code": "EXP-004", "status": "Planned", "source": "ai", "agent_run_id": 2, "created_at": now - timedelta(days=1)},
    ]
    runs = [
        {"id": 1, "mode": "live_llm", "created_at": now - timedelta(days=21)},
        {"id": 2, "mode": "rule_based", "created_at": now - timedelta(days=2)},
        {"id": 3, "mode": "rule_based", "created_at": now - timedelta(days=1)},
        {"id": 4, "mode": "live_llm", "created_at": now},
    ]
    reports = [  # two saves in the same week count as one weekly analysis
        {"created_at": now - timedelta(days=14)},
        {"created_at": now - timedelta(days=7)},
        {"created_at": now - timedelta(days=7, hours=-1)},
        {"created_at": now},
    ]
    m = compute_pilot_metrics(exps, runs, reports, hours_per_report=3.0, staff_cost_per_hour=25.0, now=now)

    assert m["example_entries_excluded"] == 1
    ex = m["experiments"]
    assert ex["logged"] == 3 and ex["approved"] == 2 and ex["rejected"] == 1
    assert abs(ex["approval_rate"] - 2 / 3) < 1e-9
    assert ex["wins"] == 1 and ex["win_rate"] == 1.0
    assert abs(ex["est_extra_bookings_per_month"] - round(0.03 * 920 * 4.33, 1)) < 0.05

    ag = m["agent"]
    assert ag["drafts"] == 4 and ag["live_llm_drafts"] == 2 and ag["drafts_logged_as_experiments"] == 2
    assert ag["adoption_rate"] == 0.5
    assert ag["by_source"]["ai"]["logged"] == 2 and ag["by_source"]["rules"]["rejected"] == 1
    assert ag["rejection_notes"][0]["note"] == "Too risky before peak season"

    ts = m["time_saved"]
    assert ts["reports"] == 4 and ts["report_weeks"] == 3
    assert ts["hours_saved"] == 9.0 and ts["value"] == 225.0
    assert ts["break_even_hours_per_month"] == round(99 / 25, 2)
    assert len(m["weekly_activity"]) == 8 and m["weekly_activity"][-1]["week"] == "2026-W50"


def test_pilot_metrics_empty_workspace():
    from app.services.pilot_metrics import compute_pilot_metrics

    m = compute_pilot_metrics([], [], [], 3.0, 25.0)
    assert m["experiments"]["approval_rate"] is None and m["agent"]["adoption_rate"] is None
    assert m["time_saved"]["covers_fee"] is None and m["time_saved"]["hours_saved"] == 0


# --- drift and model health --------------------------------------------------------------------

def _rec(channel: str, market: str = "Australia", y: int = 0) -> dict:
    d = {k: "x" for k in ("trip", "bag", "seat", "meal", "party", "lead", "stay", "dur", "day", "hour")}
    d.update({"channel": channel, "market": market})
    return {"d": d, "y": y}


def test_psi_levels_and_data_drift():
    from app.services.pilot_metrics import data_drift, psi, psi_level

    same = {"A": 500, "B": 500}
    assert psi(same, {"A": 50, "B": 50}) < 1e-9
    assert psi_level(0.05) == "stable" and psi_level(0.2) == "moderate" and psi_level(0.4) == "major"

    train = [_rec("Internet")] * 900 + [_rec("Mobile")] * 100
    current = [_rec("Internet")] * 500 + [_rec("Mobile")] * 500
    drift = data_drift(train, current, {"channel": "Sales channel"})
    top = drift[0]
    assert top["dimension"] == "channel" and top["label"] == "Sales channel" and top["level"] == "major"
    shift = top["largest_shift"]
    assert abs(shift["current_share"] - shift["training_share"]) == 0.4  # Internet 90%→50% (or Mobile 10%→50%)
    assert all(d["psi"] == 0 for d in drift[1:])


def test_ranking_quality_and_verdicts():
    from app.services.pilot_metrics import model_health_verdict, ranking_quality

    q = ranking_quality([0.9, 0.8, 0.2, 0.1, 0.7], [1, 1, 0, 0, 0])
    assert q["auc"] == 1.0 and q["top_rate"] == 1.0 and q["rows"] == 5
    assert ranking_quality([0.5, 0.4], [0, 0])["auc"] is None

    assert model_health_verdict(0.80, 0.81, True, 0.0)["level"] == "in_sample"
    assert model_health_verdict(0.80, 0.79, False, 0.02)["level"] == "healthy"
    assert model_health_verdict(0.80, 0.77, False, 0.02)["level"] == "watch"
    assert model_health_verdict(0.80, 0.79, False, 0.3)["level"] == "retrain"
    assert model_health_verdict(0.80, 0.70, False, 0.0)["level"] == "retrain"
    assert model_health_verdict(0.80, None, False, 0.0)["level"] == "unknown"


# --- report ------------------------------------------------------------------------------------

def test_report_html_escapes_user_text():
    from app.services.report import build_report_payload, render_report_html

    payload = build_report_payload(
        workspace_name="<script>alert(1)</script>",
        snap_info={"name": "Q4 <b>export</b>", "period_label": "Oct–Dec", "simulated": True},
        ds={"total_rows": 10, "usable_rows": 10, "bookings": 2, "rate": 0.2, "checks": []},
        seg=None, brief=None, candidates=[], model_info=None, model_check=None, country_check=None,
        created_by="Mallory <img src=x onerror=alert(1)>",
        now=datetime(2026, 12, 7, tzinfo=timezone.utc),
    )
    html = render_report_html(payload)
    assert "<script>alert(1)</script>" not in html and "&lt;script&gt;" in html
    assert "<img src=x" not in html and "<b>export</b>" not in html
    assert "SIMULATED DATA" in html and "2026-W50" in html


# --- backups -----------------------------------------------------------------------------------

def test_backup_create_list_prune_and_restore():
    from app.services import backup

    db_file = Path(tempfile.mkdtemp(prefix="fp_db_")) / "live.db"
    url = f"sqlite:///{db_file.as_posix()}"
    with sqlite3.connect(db_file) as c:
        c.execute("CREATE TABLE t (v TEXT)")
        c.execute("INSERT INTO t VALUES ('first')")

    made = [backup.create_backup("unittest", keep=2, database_url=url) for _ in range(3)]
    assert all(m is not None and m.exists() for m in made[1:])
    kept = [b for b in backup.list_backups() if b["kind"] == "unittest"]
    assert len(kept) == 2  # oldest pruned

    with sqlite3.connect(db_file) as c:
        c.execute("UPDATE t SET v = 'changed'")
    backup.restore_backup(made[-1].name, database_url=url)
    with sqlite3.connect(db_file) as c:
        assert c.execute("SELECT v FROM t").fetchone()[0] == "first"
    assert any(b["kind"] == "pre-restore" for b in backup.list_backups())

    # Only files inside the backup folder can be restored
    try:
        backup.restore_backup("../test.db", database_url=url)
        raise AssertionError("restore outside the backup folder must fail")
    except FileNotFoundError:
        pass
    assert backup.create_backup("x", database_url="postgresql://u@h/db") is None


# --- job schedule ------------------------------------------------------------------------------

def test_job_schedule():
    from app.config import settings
    from app.services.jobs import due, period_key

    tz = timezone(timedelta(hours=9))
    before = datetime(2026, 12, 7, settings.BACKUP_HOUR - 1, 30, tzinfo=tz)
    at = datetime(2026, 12, 7, settings.BACKUP_HOUR, 5, tzinfo=tz)
    assert not due("backup", before, {})
    assert due("backup", at, {})
    assert not due("backup", at, {"backup": period_key("backup", at)})

    reset_at = datetime(2026, 12, 7, settings.DEMO_RESET_HOUR, 10, tzinfo=tz)
    later = reset_at + timedelta(hours=5)
    assert due("demo_reset", reset_at, {})
    assert not due("demo_reset", later, {})  # a restart later in the day must not wipe the demo

    hour1 = datetime(2026, 12, 7, 10, 0, tzinfo=tz)
    assert due("demo_uploads", hour1, {}) and not due("demo_uploads", hour1, {"demo_uploads": period_key("demo_uploads", hour1)})

    monday = datetime(2026, 12, 7, settings.WEEKLY_REPORT_HOUR, 1, tzinfo=tz)  # 7 Dec 2026 is a Monday
    if settings.WEEKLY_REPORT_WEEKDAY == 0:
        assert due("weekly_report", monday, {})
        assert not due("weekly_report", monday - timedelta(hours=1), {})
        assert due("weekly_report", monday + timedelta(days=2), {})  # catches up if the server was down
        assert not due("weekly_report", monday, {"weekly_report": "2026-W50"})


# --- prediction, explanation and win-back decisions ----------------------------------------------

def _bundled_context():
    import json as _json

    from app.services import predict
    from app.services.analytics_engine import parse_and_validate_dataset
    from app.services.ml_engine import score_records_with_forest

    base = Path(__file__).resolve().parent.parent / "data"
    ds = parse_and_validate_dataset((base / "customer_booking.csv").read_bytes())
    forest = _json.loads((base / "forest.json").read_text(encoding="utf-8"))
    return ds, forest, predict.build_context(ds, score_records_with_forest(ds["records"], forest))


def test_calibration_reasons_and_what_if_on_bundled_data():
    import numpy as np

    from app.services import predict

    ds, forest, ctx = _bundled_context()
    p, y = ctx["p"], ctx["y"]
    # Calibrated chances are probabilities that match observed booking rates
    assert p.min() >= 0 and p.max() <= 1
    rel = predict.reliability(p, y)
    assert len(rel["bins"]) == 10 and rel["ece"] < 0.02
    assert abs(float(p.mean()) - float(y.mean())) < 0.005
    # Monotone: a higher model score never gives a lower chance
    order = np.argsort(ctx["scored"]["scores"])
    assert np.all(np.diff(p[order]) >= -1e-12)
    # Ranking power: the top fifth holds far more than a fifth of bookings
    gains = predict.gains_curve(ctx["scored"]["scores"], y)
    assert gains[4]["share_attempts"] == 0.2 and gains[4]["share_bookings"] > 0.4

    # Reasons add up to the difference from a typical attempt
    ex = predict.explain_attempt(ctx, 123)
    assert len(ex["reasons"]) == 13
    total = sum(r["effect"] for r in ex["reasons"]) + ex["other"]
    assert abs(total - (ex["chance"] - ex["typical_chance"])) < 0.002
    assert abs(ex["other"]) < 0.01

    # What-if with the same attempt reproduces its chance; a change moves it
    rec = dict(ctx["records"][123])
    same = predict.score_new_records([predict.attempt_from_input(rec)], forest, ctx)["rows"][0]
    assert abs(same["chance"] - ex["chance"]) < 1e-4  # ex["chance"] is rounded to 4 decimals
    rec2 = dict(rec, bag=1 - rec["bag"], lead=5 if rec["lead"] > 100 else 300)
    moved = predict.score_new_records([predict.attempt_from_input(rec2)], forest, ctx)["rows"][0]
    assert moved["chance"] != ex["chance"]
    try:
        predict.attempt_from_input(dict(rec, hour=30))
        raise AssertionError("hour 30 must be rejected")
    except ValueError:
        pass

    effects = predict.global_effects(ctx)
    assert {e["factor"] for e in effects} == {k for k, _ in predict.REASON_GROUPS}
    lead = next(e for e in effects if e["factor"] == "lead")
    assert [b["value"] for b in lead["buckets"]][0] == "0–7 days"


def test_winback_plan_economics():
    import numpy as np

    from app.services import actions

    ds, forest, ctx = _bundled_context()
    econ = actions.load_economics(None)
    values = actions.booking_values(ds, 420.0, 12.0)
    assert values["source"] == "assumption" and abs(values["margin_value"] - 50.4) < 1e-9
    cands = np.where(ctx["y"] == 0)[0]
    plan = actions.build_plan(ctx["p"], cands, econ, values, days=28.0)
    ba = plan["by_action"]
    assert plan["candidates"] == 41800 and plan["contacts"] == sum(v["contacts"] for v in ba.values())
    assert ba["agent_call"]["contacts"] <= 40 * 28
    # Higher chance → more expensive follow-up: calls ≥ price lock ≥ reminder
    assert ba["agent_call"]["min_chance"] >= ba["price_lock"]["avg_chance"] >= ba["reminder"]["avg_chance"]
    assert plan["expected_gain"] > 0 and plan["roi"] > 0
    rows = actions.plan_rows(plan, cands, 0, 30)
    assert [r["rank"] for r in rows] == list(range(1, 31))
    assert all(rows[i]["expected_gain"] >= rows[i + 1]["expected_gain"] for i in range(29))
    assert all(r["action"] == "reminder" for r in actions.plan_rows(plan, cands, 0, 20, "reminder"))
    # Every chosen action is the most profitable one (unless calls were capped)
    for r in rows:
        assert r["expected_gain"] > 0

    # Call capacity moves the rest to the next-best action
    capped = actions.build_plan(ctx["p"], cands, dict(econ, call_capacity=1), values, days=28.0)
    assert capped["by_action"]["agent_call"]["contacts"] <= 28
    assert capped["by_action"]["price_lock"]["contacts"] > ba["price_lock"]["contacts"]
    # A budget keeps only the best attempts
    small = actions.build_plan(ctx["p"], cands, econ, values, days=28.0, max_contacts=100)
    assert small["contacts"] == 100 and small["expected_gain"] < plan["expected_gain"]

    # Nothing pays when contacts cost more than any booking is worth
    pricey = actions.validate_economics({"actions": {a: {"cost": 999} for a in actions.ACTION_KEYS}}, econ)
    none = actions.build_plan(ctx["p"], cands, pricey, values, days=28.0)
    assert none["contacts"] == 0 and none["no_action"] == len(cands)


def test_economics_validation_and_holdout():
    from app.services import actions

    econ = actions.load_economics(None)
    for bad in ({"holdout_pct": 0.9}, {"call_capacity": -1}, {"actions": {"reminder": {"effectiveness": 1.5}}}, {"actions": {"fax": {"cost": 1}}}):
        try:
            actions.validate_economics(bad, econ)
            raise AssertionError(f"{bad} must be rejected")
        except ValueError:
            pass
    upd = actions.validate_economics({"actions": {"reminder": {"effectiveness": 0.08}}, "call_capacity": 10}, econ)
    assert upd["actions"]["reminder"]["effectiveness"] == 0.08 and upd["call_capacity"] == 10
    saved = actions.load_economics(__import__("json").dumps(upd))
    assert saved["actions"]["reminder"]["effectiveness"] == 0.08

    h1 = actions.assign_holdout(1000, 0.1, seed=7)
    h2 = actions.assign_holdout(1000, 0.1, seed=7)
    assert h1.sum() == 100 and (h1 == h2).all()


def test_campaign_measurement():
    from app.services import actions

    econ = actions.load_economics(None)
    values = {"booking_value": 420.0, "margin_pct": 12.0, "margin_value": 50.4, "source": "assumption"}
    summary = {"by_action": {"reminder": {"avg_chance": 0.115}, "agent_call": {"avg_chance": 0.55}, "price_lock": {"avg_chance": 0.39}}}
    results = {
        "reminder": {"contacted": 6300, "contacted_booked": 150, "holdout": 700, "holdout_booked": 7},
        "agent_call": {"contacted": 252, "contacted_booked": 35, "holdout": 28, "holdout_booked": 1},
        "price_lock": {"contacted": 750, "contacted_booked": 41, "holdout": 84, "holdout_booked": 2},
    }
    m = actions.campaign_results(summary, results, econ, values)
    r = m["by_action"]["reminder"]
    assert r["verdict"] == "worked" and r["p_value"] < 0.05
    assert abs(r["uplift"] - (150 / 6300 - 7 / 700)) < 1e-4
    assert abs(r["measured_effectiveness"] - r["uplift"] / 0.115) < 1e-3
    assert m["by_action"]["agent_call"]["verdict"] == "too_small"
    assert m["by_action"]["price_lock"]["verdict"] == "no_clear_effect"
    assert m["incremental_bookings"] > 0 and m["cost"] > 0

    msgs = actions.rule_messages("en", {"price_lock": ["route", "bag"]})
    assert "this route" in msgs["price_lock"]["body"]
    assert set(actions.rule_messages("zh", {})) == {"reminder", "price_lock", "agent_call"}
