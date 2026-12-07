"""Pilot metrics and model/data health — the evidence behind the Lean Canvas.

Lean Canvas, Key metrics: "hours saved per report, paid renewals and the difference in booking rates
between test and control groups". Unfair advantage: "a record of which checkout changes each agency
tested, on which routes, and with what result". This module turns the experiment log, the agent's
drafts and the saved weekly reports into those numbers, and checks whether the scoring model still
fits the data it is used on.

Everything here is plain Python on plain dicts, so it can be unit-tested without a database.
"""

from __future__ import annotations

import math
from collections import Counter
from datetime import datetime, timezone
from typing import Any, Iterable, Optional

from .analytics_engine import two_prop_ztest

PRICE_PER_MONTH_USD = 99.0  # Lean Canvas revenue hypothesis
WEEKS_PER_MONTH = 4.33
APPROVED_STATUSES = {"Planned", "Running", "Finished", "Rolled Out"}


def _as_dt(v: Any) -> Optional[datetime]:
    if v is None:
        return None
    if isinstance(v, datetime):
        return v if v.tzinfo else v.replace(tzinfo=timezone.utc)
    try:
        d = datetime.fromisoformat(str(v))
        return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def iso_week(d: datetime) -> str:
    y, w, _ = d.isocalendar()
    return f"{y}-W{w:02d}"


def experiment_outcome(result: Optional[dict[str, Any]]) -> Optional[dict[str, Any]]:
    """Variant vs control from a recorded result, or None if there is no usable result."""
    if not result:
        return None
    try:
        cn, cb, vn, vb = (int(result[k]) for k in ("cn", "cb", "vn", "vb"))
    except (KeyError, TypeError, ValueError):
        return None
    if cn <= 0 or vn <= 0:
        return None
    cr, vr = cb / cn, vb / vn
    _z, p_val = two_prop_ztest(vb, vn, cb, cn)
    lift = (vr / cr - 1.0) if cr > 0 else 0.0
    verdict = ("won" if lift > 0 else "lost") if p_val < 0.05 else "no_difference"
    return {"control_rate": cr, "variant_rate": vr, "relative_lift": lift, "p_value": p_val, "verdict": verdict}


def compute_pilot_metrics(
    experiments: list[dict[str, Any]],
    runs: list[dict[str, Any]],
    reports: list[dict[str, Any]],
    hours_per_report: float,
    staff_cost_per_hour: float,
    now: Optional[datetime] = None,
    campaigns: Optional[list[dict[str, Any]]] = None,
) -> dict[str, Any]:
    """`campaigns`: serialized win-back campaigns (with their `measured` results)."""
    now = now or datetime.now(timezone.utc)
    example_count = sum(1 for e in experiments if e.get("is_demo"))
    real = [e for e in experiments if not e.get("is_demo")]

    by_status = Counter(e.get("status", "") for e in real)
    approved = [e for e in real if e.get("status") in APPROVED_STATUSES]
    rejected = [e for e in real if e.get("status") == "Rejected"]
    decided = len(approved) + len(rejected)

    outcomes = []
    for e in real:
        o = experiment_outcome(e.get("result"))
        if o:
            outcomes.append((e, o))
    wins = [(e, o) for e, o in outcomes if o["verdict"] == "won"]
    losses = [(e, o) for e, o in outcomes if o["verdict"] == "lost"]
    flat = [(e, o) for e, o in outcomes if o["verdict"] == "no_difference"]
    extra_bookings = sum(
        max(0.0, o["variant_rate"] - o["control_rate"]) * float(e.get("weekly_attempts") or 0) * WEEKS_PER_MONTH
        for e, o in wins
    )

    def by_source(src: str) -> dict[str, Any]:
        group = [e for e in real if (e.get("source") or "rules") == src]
        g_appr = sum(1 for e in group if e.get("status") in APPROVED_STATUSES)
        g_rej = sum(1 for e in group if e.get("status") == "Rejected")
        g_out = [experiment_outcome(e.get("result")) for e in group]
        g_out = [o for o in g_out if o]
        g_win = sum(1 for o in g_out if o["verdict"] == "won")
        return {
            "logged": len(group),
            "approved": g_appr,
            "rejected": g_rej,
            "approval_rate": (g_appr / (g_appr + g_rej)) if (g_appr + g_rej) else None,
            "with_result": len(g_out),
            "wins": g_win,
            "win_rate": (g_win / len(g_out)) if g_out else None,
        }

    camps = campaigns or []
    real_camps = [c for c in camps if not c.get("is_demo")]
    run_ids_logged = {e.get("agent_run_id") for e in real if e.get("agent_run_id")} | {
        c.get("agent_run_id") for c in real_camps if c.get("agent_run_id")
    }
    live_runs = sum(1 for r in runs if r.get("mode") == "live_llm")
    rejection_notes = [
        {"exp_code": e.get("exp_code"), "pattern_label": e.get("pattern_label"), "note": (e.get("approval_note") or "").strip()}
        for e in rejected
    ]

    report_dates = [d for d in (_as_dt(r.get("created_at")) for r in reports) if d]
    first = min(report_dates) if report_dates else None
    months_active = max(1.0, ((now - first).days / 30.44)) if first else 0.0
    # One weekly analysis is replaced per week, so saving the report twice in a week does not double the hours.
    report_weeks = {iso_week(d) for d in report_dates}
    hours_saved = len(report_weeks) * hours_per_report
    value = hours_saved * staff_cost_per_hour
    monthly_value = (value / months_active) if months_active else 0.0
    break_even_hours = PRICE_PER_MONTH_USD / staff_cost_per_hour if staff_cost_per_hour > 0 else None

    # Activity in the last 8 ISO weeks
    weeks = []
    for i in range(7, -1, -1):
        d = datetime.fromtimestamp(now.timestamp() - i * 7 * 86400, tz=timezone.utc)
        weeks.append(iso_week(d))
    run_weeks = Counter(iso_week(d) for d in (_as_dt(r.get("created_at")) for r in runs) if d)
    exp_weeks = Counter(iso_week(d) for d in (_as_dt(e.get("created_at")) for e in real) if d)
    rep_weeks = Counter(iso_week(d) for d in report_dates)

    measured = [c["measured"] for c in real_camps if c.get("measured")]
    camp_dates = [d for d in (_as_dt(c.get("created_at")) for c in real_camps) if d]
    camp_months = max(1.0, ((now - min(camp_dates)).days / 30.44)) if camp_dates else 0.0
    inc_profit = sum(m.get("incremental_profit") or 0.0 for m in measured)
    camp_cost = sum(m.get("cost") or 0.0 for m in measured)
    monthly_inc_profit = (inc_profit / camp_months) if camp_months else 0.0
    campaigns_out = {
        "logged": len(real_camps),
        "examples_excluded": len(camps) - len(real_camps),
        "running": sum(1 for c in real_camps if c.get("status") == "Running"),
        "finished": len(measured),
        "contacts": sum((c.get("summary") or {}).get("contacts", 0) for c in real_camps if c.get("measured")),
        "incremental_bookings": round(sum(m.get("incremental_bookings") or 0.0 for m in measured), 1),
        "incremental_profit": round(inc_profit, 2),
        "cost": round(camp_cost, 2),
        "roi": round(inc_profit / camp_cost, 2) if camp_cost > 0 else None,
        "monthly_incremental_profit": round(monthly_inc_profit, 2),
        "covers_fee": (monthly_inc_profit >= PRICE_PER_MONTH_USD) if measured else None,
        "worked_actions": sorted({a for m in measured for a, v in (m.get("by_action") or {}).items() if v.get("verdict") == "worked"}),
    }

    return {
        "example_entries_excluded": example_count + (len(camps) - len(real_camps)),
        "campaigns": campaigns_out,
        "experiments": {
            "logged": len(real),
            "by_status": dict(by_status),
            "approved": len(approved),
            "rejected": len(rejected),
            "approval_rate": (len(approved) / decided) if decided else None,
            "with_result": len(outcomes),
            "wins": len(wins),
            "losses": len(losses),
            "no_difference": len(flat),
            "win_rate": (len(wins) / len(outcomes)) if outcomes else None,
            "avg_winning_lift": (sum(o["relative_lift"] for _, o in wins) / len(wins)) if wins else None,
            "est_extra_bookings_per_month": round(extra_bookings, 1),
        },
        "agent": {
            "drafts": len(runs),
            "live_llm_drafts": live_runs,
            "rule_based_drafts": len(runs) - live_runs,
            "drafts_logged_as_experiments": len(run_ids_logged),
            "adoption_rate": (len(run_ids_logged) / len(runs)) if runs else None,
            "by_source": {"ai": by_source("ai"), "rules": by_source("rules")},
            "rejection_notes": rejection_notes[:10],
        },
        "time_saved": {
            "reports": len(reports),
            "report_weeks": len(report_weeks),
            "hours_per_report": hours_per_report,
            "staff_cost_per_hour": staff_cost_per_hour,
            "hours_saved": round(hours_saved, 1),
            "value": round(value, 2),
            "months_active": round(months_active, 2),
            "monthly_value": round(monthly_value, 2),
            "price_per_month": PRICE_PER_MONTH_USD,
            "break_even_hours_per_month": round(break_even_hours, 2) if break_even_hours else None,
            "covers_fee": (monthly_value >= PRICE_PER_MONTH_USD) if reports else None,
        },
        "weekly_activity": [
            {"week": w, "drafts": run_weeks.get(w, 0), "experiments": exp_weeks.get(w, 0), "reports": rep_weeks.get(w, 0)}
            for w in weeks
        ],
    }


# --- Model and data health -----------------------------------------------------------------

DRIFT_DIMS = ["channel", "trip", "bag", "seat", "meal", "party", "lead", "stay", "dur", "day", "hour", "market"]
PSI_EPS = 1e-4


def psi(expected: dict[str, int], actual: dict[str, int]) -> float:
    """Population stability index between two category counts (0 = identical)."""
    e_tot = sum(expected.values()) or 1
    a_tot = sum(actual.values()) or 1
    total = 0.0
    for k in set(expected) | set(actual):
        e = max(PSI_EPS, expected.get(k, 0) / e_tot)
        a = max(PSI_EPS, actual.get(k, 0) / a_tot)
        total += (a - e) * math.log(a / e)
    return total


def psi_level(v: float) -> str:
    return "stable" if v < 0.1 else ("moderate" if v < 0.25 else "major")


def _counts(records: Iterable[dict[str, Any]], dim: str, keep: Optional[set[str]] = None) -> dict[str, int]:
    c: Counter = Counter()
    for r in records:
        v = r["d"][dim]
        if keep is not None and v not in keep:
            v = "Other"
        c[v] += 1
    return dict(c)


def data_drift(train_records: list[dict[str, Any]], current_records: list[dict[str, Any]], labels: dict[str, str]) -> list[dict[str, Any]]:
    """PSI per dimension between the model's training data and the current export.

    Booking markets are reduced to the 10 largest in the training data plus "Other", so that many
    tiny markets do not inflate the index.
    """
    out = []
    for dim in DRIFT_DIMS:
        keep = None
        if dim == "market":
            top = Counter(r["d"][dim] for r in train_records).most_common(10)
            keep = {k for k, _ in top}
        exp_c = _counts(train_records, dim, keep)
        act_c = _counts(current_records, dim, keep)
        v = psi(exp_c, act_c)
        e_tot = sum(exp_c.values()) or 1
        a_tot = sum(act_c.values()) or 1
        shifts = sorted(
            ((k, exp_c.get(k, 0) / e_tot, act_c.get(k, 0) / a_tot) for k in set(exp_c) | set(act_c)),
            key=lambda x: abs(x[2] - x[1]),
            reverse=True,
        )
        k, e_share, a_share = shifts[0] if shifts else ("", 0.0, 0.0)
        out.append({
            "dimension": dim,
            "label": labels.get(dim, dim),
            "psi": round(v, 4),
            "level": psi_level(v),
            "largest_shift": {"value": k, "training_share": round(e_share, 4), "current_share": round(a_share, 4)},
        })
    out.sort(key=lambda x: x["psi"], reverse=True)
    return out


def ranking_quality(scores: list[float], outcomes: list[int], top_frac: float = 0.2) -> dict[str, Any]:
    """ROC-AUC and the booking rate of the top-scored fifth, on data with known outcomes."""
    n = len(scores)
    if n == 0 or len(set(outcomes)) < 2:
        return {"auc": None, "top_rate": None, "base_rate": (sum(outcomes) / n) if n else None, "rows": n}
    from sklearn.metrics import roc_auc_score

    auc = float(roc_auc_score(outcomes, scores))
    order = sorted(range(n), key=lambda i: scores[i], reverse=True)
    k = max(1, int(n * top_frac))
    top_rate = sum(outcomes[i] for i in order[:k]) / k
    return {"auc": auc, "top_rate": top_rate, "base_rate": sum(outcomes) / n, "rows": n}


def model_health_verdict(holdout_auc: Optional[float], current_auc: Optional[float], same_data: bool, worst_psi: float) -> dict[str, str]:
    if current_auc is None:
        return {"level": "unknown", "message": "No outcomes to score against."}
    if same_data:
        return {
            "level": "in_sample",
            "message": "This export is the model's own training data, so its score here is optimistic. Upload a newer export to check the model.",
        }
    drop = (holdout_auc or current_auc) - current_auc
    if drop > 0.05 or worst_psi >= 0.25:
        return {"level": "retrain", "message": "Ranking quality fell or the traveler mix shifted a lot: retrain the model on recent data."}
    if drop > 0.02 or worst_psi >= 0.1:
        return {"level": "watch", "message": "Small drop in ranking quality or a moderate shift in the traveler mix: watch the next export."}
    return {"level": "healthy", "message": "The model ranks this export about as well as its hold-out test."}
