"""From booking chance to a follow-up decision: who to contact, how, and what it is expected to earn.

For an attempt that did not end in a booking, `chance` is the booking chance of similar attempts.
Each follow-up action wins back a share of that buying intent (its *effectiveness*) at a cost:

    expected recovered bookings = chance × effectiveness
    expected gain = recovered × margin per booking − cost per contact − recovered × incentive × booking value

The best action per attempt is the one with the highest expected gain; attempts where every action
loses money get no follow-up. Effectiveness values start as assumptions and are replaced by what
campaigns measure against a hold-out group (see campaign_results).
"""

from __future__ import annotations

import json
import math
from typing import Any, Optional

import numpy as np

from .analytics_engine import two_prop_ztest

ACTION_KEYS = ["reminder", "price_lock", "agent_call"]

DEFAULT_ECONOMICS: dict[str, Any] = {
    "actions": {
        "reminder": {"label": "Reminder e-mail / SMS", "cost": 0.05, "effectiveness": 0.05, "incentive": 0.0},
        "price_lock": {"label": "24-hour price lock offer", "cost": 0.60, "effectiveness": 0.10, "incentive": 0.02},
        "agent_call": {"label": "Call or chat by an agent", "cost": 3.50, "effectiveness": 0.20, "incentive": 0.0},
    },
    "call_capacity": 40,  # agent calls per day
    "holdout_pct": 0.10,
}

LIMITS = {
    "cost": (0.0, 1000.0),
    "effectiveness": (0.0, 1.0),
    "incentive": (0.0, 0.5),
    "call_capacity": (0, 5000),
    "holdout_pct": (0.05, 0.5),
}


def load_economics(raw: Optional[str]) -> dict[str, Any]:
    econ = json.loads(json.dumps(DEFAULT_ECONOMICS))
    try:
        saved = json.loads(raw or "{}") or {}
    except ValueError:
        saved = {}
    for k in ("call_capacity", "holdout_pct"):
        if k in saved:
            econ[k] = saved[k]
    for a in ACTION_KEYS:
        for f in ("cost", "effectiveness", "incentive", "source"):
            v = (saved.get("actions") or {}).get(a, {}).get(f)
            if v is not None:
                econ["actions"][a][f] = v
    for a in ACTION_KEYS:
        econ["actions"][a].setdefault("source", "assumption")
    return econ


def validate_economics(update: dict[str, Any], current: dict[str, Any]) -> dict[str, Any]:
    """Merges an update into the current settings. Raises ValueError on out-of-range values."""
    econ = json.loads(json.dumps(current))
    if update.get("call_capacity") is not None:
        v = int(update["call_capacity"])
        lo, hi = LIMITS["call_capacity"]
        if not lo <= v <= hi:
            raise ValueError(f"call_capacity must be between {lo} and {hi}.")
        econ["call_capacity"] = v
    if update.get("holdout_pct") is not None:
        v = float(update["holdout_pct"])
        lo, hi = LIMITS["holdout_pct"]
        if not lo <= v <= hi:
            raise ValueError(f"holdout_pct must be between {lo} and {hi}.")
        econ["holdout_pct"] = v
    for a, fields in (update.get("actions") or {}).items():
        if a not in ACTION_KEYS:
            raise ValueError(f"Unknown action {a}.")
        for f in ("cost", "effectiveness", "incentive"):
            if fields.get(f) is None:
                continue
            v = float(fields[f])
            lo, hi = LIMITS[f]
            if not lo <= v <= hi:
                raise ValueError(f"{a}.{f} must be between {lo} and {hi}.")
            econ["actions"][a][f] = v
            if f == "effectiveness":
                econ["actions"][a]["source"] = "assumption"
    return econ


def booking_values(ds: dict[str, Any], avg_booking_value: float, gross_margin_pct: float) -> dict[str, Any]:
    if ds.get("avg_order_value"):
        value, source = float(ds["avg_order_value"]), "data"
    else:
        value, source = float(avg_booking_value), "assumption"
    return {"booking_value": value, "margin_pct": float(gross_margin_pct), "margin_value": value * gross_margin_pct / 100.0, "source": source}


def gains_matrix(p: np.ndarray, econ: dict[str, Any], values: dict[str, Any]) -> tuple[np.ndarray, np.ndarray]:
    """Expected recovered bookings and expected gain for every attempt × action (columns = ACTION_KEYS)."""
    p = np.asarray(p, dtype=float)
    rec = np.zeros((len(p), len(ACTION_KEYS)))
    gain = np.zeros((len(p), len(ACTION_KEYS)))
    for j, a in enumerate(ACTION_KEYS):
        cfg = econ["actions"][a]
        r = p * float(cfg["effectiveness"])
        rec[:, j] = r
        gain[:, j] = r * values["margin_value"] - float(cfg["cost"]) - r * float(cfg["incentive"]) * values["booking_value"]
    return rec, gain


def choose_actions(gain: np.ndarray, call_capacity: int) -> np.ndarray:
    """Best action index per attempt (-1 = no follow-up), with at most `call_capacity` agent calls."""
    best = np.argmax(gain, axis=1)
    best_gain = gain[np.arange(len(gain)), best]
    best = np.where(best_gain > 0, best, -1)
    call = ACTION_KEYS.index("agent_call")
    callers = np.where(best == call)[0]
    if len(callers) > call_capacity:
        others = np.delete(gain, call, axis=1)
        other_keys = [i for i in range(len(ACTION_KEYS)) if i != call]
        alt_best = np.asarray(other_keys)[np.argmax(others[callers], axis=1)]
        alt_gain = others[callers].max(axis=1)
        advantage = gain[callers, call] - alt_gain
        keep = callers[np.argsort(-advantage)[:call_capacity]]
        moved = np.setdiff1d(callers, keep)
        alt_for = dict(zip(callers.tolist(), zip(alt_best.tolist(), alt_gain.tolist())))
        for i in moved.tolist():
            a, g = alt_for[i]
            best[i] = a if g > 0 else -1
    return best


def build_plan(
    p: np.ndarray,
    candidates: np.ndarray,
    econ: dict[str, Any],
    values: dict[str, Any],
    days: float,
    max_contacts: Optional[int] = None,
) -> dict[str, Any]:
    """The follow-up plan for the candidate attempts (indices into p) over a period of `days`.

    Agent calls are limited to call_capacity per day; reminders and offers are automated. With
    max_contacts set (a budget), only the attempts with the highest expected gain are kept.
    """
    days = max(1.0, float(days))
    call_capacity = int(round(econ["call_capacity"] * days))
    candidates = np.asarray(candidates, dtype=np.int64)
    pc = np.asarray(p, dtype=float)[candidates]
    rec, gain = gains_matrix(pc, econ, values)
    best = choose_actions(gain, call_capacity)
    rows_ix = np.arange(len(gain))
    best_gain = np.where(best >= 0, gain[rows_ix, np.maximum(best, 0)], 0.0)
    best_rec = np.where(best >= 0, rec[rows_ix, np.maximum(best, 0)], 0.0)

    worth = np.where(best >= 0)[0]
    order = worth[np.argsort(-best_gain[worth], kind="stable")]
    chosen = order[: int(max_contacts)] if max_contacts else order

    by_action = {}
    for j, a in enumerate(ACTION_KEYS):
        m = chosen[best[chosen] == j]
        cfg = econ["actions"][a]
        exp_rec = float(best_rec[m].sum())
        cost = float(len(m) * cfg["cost"] + exp_rec * cfg["incentive"] * values["booking_value"])
        by_action[a] = {
            "contacts": int(len(m)),
            "per_day": round(len(m) / days, 1),
            "avg_chance": round(float(pc[m].mean()), 4) if len(m) else None,
            "min_chance": round(float(pc[m].min()), 4) if len(m) else None,
            "expected_bookings": round(exp_rec, 2),
            "expected_revenue": round(exp_rec * values["booking_value"], 2),
            "expected_cost": round(cost, 2),
            "expected_gain": round(float(best_gain[m].sum()), 2),
        }
    exp_rec = float(best_rec[chosen].sum())
    gain_sum = float(best_gain[chosen].sum())
    cost_sum = sum(v["expected_cost"] for v in by_action.values())

    curve = []
    if len(order):
        cum = np.cumsum(best_gain[order])
        steps = sorted({max(1, int(round(len(order) * f))) for f in np.linspace(0.05, 1.0, 20)})
        curve = [{"contacts": int(k), "expected_gain": round(float(cum[k - 1]), 2)} for k in steps]

    return {
        "candidates": int(len(candidates)),
        "days": round(days, 1),
        "contacts": int(len(chosen)),
        "contacts_per_day": round(len(chosen) / days, 1),
        "no_action": int(len(candidates) - len(worth)),
        "expected_bookings": round(exp_rec, 2),
        "expected_bookings_per_day": round(exp_rec / days, 2),
        "expected_revenue": round(exp_rec * values["booking_value"], 2),
        "expected_cost": round(cost_sum, 2),
        "expected_gain": round(gain_sum, 2),
        "expected_gain_per_month": round(gain_sum / days * 30.4, 2),
        "roi": round(gain_sum / cost_sum, 2) if cost_sum > 0 else None,
        "by_action": by_action,
        "profit_curve": curve,
        "call_capacity_period": call_capacity,
        "max_contacts": int(max_contacts) if max_contacts else None,
        # ranked plan: candidate position, action index, chance, expected recovered, expected gain
        "_order": chosen,
        "_best": best,
        "_pc": pc,
        "_rec": best_rec,
        "_gain": best_gain,
        "_gains": gain,
    }


def plan_rows(plan: dict[str, Any], candidates: np.ndarray, start: int = 0, limit: int = 50, action: Optional[str] = None) -> list[dict[str, Any]]:
    order = plan["_order"]
    if action in ACTION_KEYS:
        order = order[plan["_best"][order] == ACTION_KEYS.index(action)]
    out = []
    for rank, i in enumerate(order[start : start + limit].tolist(), start=start + 1):
        out.append({
            "rank": rank,
            "idx": int(candidates[i]),
            "chance": round(float(plan["_pc"][i]), 4),
            "action": ACTION_KEYS[int(plan["_best"][i])],
            "expected_bookings": round(float(plan["_rec"][i]), 4),
            "expected_gain": round(float(plan["_gain"][i]), 3),
        })
    return out


def public_plan(plan: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in plan.items() if not k.startswith("_")}


def action_gains_for(p: float, econ: dict[str, Any], values: dict[str, Any]) -> list[dict[str, Any]]:
    rec, gain = gains_matrix(np.asarray([p]), econ, values)
    out = []
    for j, a in enumerate(ACTION_KEYS):
        out.append({
            "action": a,
            "label": econ["actions"][a]["label"],
            "expected_bookings": round(float(rec[0, j]), 4),
            "expected_gain": round(float(gain[0, j]), 3),
        })
    best = max(out, key=lambda x: x["expected_gain"])
    return [dict(x, best=(x is best and x["expected_gain"] > 0)) for x in out]


# --- campaigns -------------------------------------------------------------------------------

def assign_holdout(n: int, holdout_pct: float, seed: int) -> np.ndarray:
    """True for attempts kept out of the follow-up so the campaign can be measured (random, reproducible)."""
    rng = np.random.default_rng(seed)
    k = int(round(n * holdout_pct))
    mask = np.zeros(n, dtype=bool)
    if n and k:
        mask[rng.choice(n, size=min(k, n), replace=False)] = True
    return mask


def campaign_results(plan_summary: dict[str, Any], results: dict[str, Any], econ: dict[str, Any], values: dict[str, Any]) -> dict[str, Any]:
    """Measured effect of each action: contacted vs hold-out, incremental bookings and profit."""
    out: dict[str, Any] = {}
    tot_inc = tot_profit = tot_cost = 0.0
    for a in ACTION_KEYS:
        r = (results or {}).get(a)
        if not r:
            continue
        cn, cb = int(r.get("contacted", 0)), int(r.get("contacted_booked", 0))
        hn, hb = int(r.get("holdout", 0)), int(r.get("holdout_booked", 0))
        if cn <= 0:
            continue
        cfg = econ["actions"][a]
        c_rate = cb / cn
        h_rate = hb / hn if hn > 0 else None
        uplift = c_rate - h_rate if h_rate is not None else None
        p_val = two_prop_ztest(cb, cn, hb, hn)[1] if hn > 0 else None
        inc = uplift * cn if uplift is not None else None
        cost = cn * cfg["cost"] + cb * cfg["incentive"] * values["booking_value"]
        profit = inc * values["margin_value"] - cost if inc is not None else None
        avg_p = (plan_summary.get("by_action", {}).get(a, {}) or {}).get("avg_chance")
        measured_eff = (uplift / avg_p) if (uplift is not None and avg_p) else None
        if p_val is None:
            verdict = "no_holdout"
        elif hn < 30:
            verdict = "too_small"
        elif p_val < 0.05:
            verdict = "worked" if uplift > 0 else "hurt"
        else:
            verdict = "no_clear_effect"
        out[a] = {
            "contacted": cn,
            "contacted_booked": cb,
            "contacted_rate": round(c_rate, 4),
            "holdout": hn,
            "holdout_booked": hb,
            "holdout_rate": round(h_rate, 4) if h_rate is not None else None,
            "uplift": round(uplift, 4) if uplift is not None else None,
            "p_value": round(p_val, 4) if p_val is not None else None,
            "verdict": verdict,
            "incremental_bookings": round(inc, 1) if inc is not None else None,
            "cost": round(cost, 2),
            "incremental_profit": round(profit, 2) if profit is not None else None,
            "assumed_effectiveness": cfg["effectiveness"],
            "measured_effectiveness": round(max(0.0, min(1.0, measured_eff)), 4) if measured_eff is not None else None,
        }
        if inc is not None:
            tot_inc += inc
            tot_profit += profit
        tot_cost += cost
    return {
        "by_action": out,
        "incremental_bookings": round(tot_inc, 1),
        "incremental_profit": round(tot_profit, 2),
        "cost": round(tot_cost, 2),
        "roi": round(tot_profit / tot_cost, 2) if tot_cost > 0 else None,
    }


# --- rule-based briefing and messages (used when no LLM is available) -----------------------------

FACTOR_HINTS_EN = {
    "bag": "their baggage choice",
    "seat": "their seat choice",
    "meal": "their meal choice",
    "lead": "the departure date",
    "route": "this route",
    "market": "their market",
    "channel": "the device they used",
    "stay": "the trip length",
    "trip": "the trip type",
    "party": "the party size",
    "hour": "the departure time",
    "day": "the departure day",
    "dur": "the flight length",
}


def rule_briefing(plan: dict[str, Any], econ: dict[str, Any], values: dict[str, Any], lang: str) -> str:
    ba = plan["by_action"]
    money = lambda v: f"${v:,.0f}"  # noqa: E731
    if lang == "zh":
        parts = [
            f"这份数据约 {plan['days']:.0f} 天，有 {plan['candidates']:,} 次预订尝试没有完成。模型认为其中 {plan['contacts']:,} 次值得跟进（预期收益大于成本），约每天 {plan['contacts_per_day']:,.0f} 次。",
            f"分工：最有希望的 {ba['agent_call']['contacts']:,} 次由客服打电话（每天上限 {econ['call_capacity']} 通），"
            f"{ba['price_lock']['contacts']:,} 次发 24 小时锁价，{ba['reminder']['contacts']:,} 次发自动提醒。",
            f"预计挽回约 {plan['expected_bookings']:,.0f} 单，扣除成本后多赚约 {money(plan['expected_gain'])}（约每月 {money(plan['expected_gain_per_month'])}）。",
            f"每次活动随机留出 {econ['holdout_pct']:.0%} 不联系，用来证明效果。各渠道的挽回比例目前是假设，跑完一次活动后可以换成实测值。",
        ]
        if values["source"] == "assumption":
            parts.append(f"数据里没有票价，按每单 {money(values['booking_value'])}、毛利 {values['margin_pct']:.0f}% 估算。")
        return "".join(parts)
    parts = [
        f"This export covers about {plan['days']:.0f} days; {plan['candidates']:,} booking attempts did not end in a booking. "
        f"The model finds {plan['contacts']:,} worth a follow-up (expected gain above cost), about {plan['contacts_per_day']:,.0f} a day.",
        f" The most promising {ba['agent_call']['contacts']:,} get an agent call (up to {econ['call_capacity']} a day), "
        f"{ba['price_lock']['contacts']:,} get a 24-hour price lock and {ba['reminder']['contacts']:,} an automatic reminder.",
        f" Expected: about {plan['expected_bookings']:,.0f} bookings won back and {money(plan['expected_gain'])} profit after costs "
        f"(about {money(plan['expected_gain_per_month'])} a month).",
        f" Every campaign holds out a random {econ['holdout_pct']:.0%} so the effect can be measured; win-back rates are assumptions until a campaign measures them.",
    ]
    if values["source"] == "assumption":
        parts.append(f" The export has no prices, so value is estimated at {money(values['booking_value'])} per booking and {values['margin_pct']:.0f}% margin.")
    return "".join(parts)


def rule_messages(lang: str, group_factors: dict[str, list[str]]) -> dict[str, dict[str, str]]:
    """Template follow-up messages; the strongest positive reasons of each group shape the wording."""
    zh_words = {"bag": "您选好的行李额度", "seat": "您选好的座位", "meal": "您选好的餐食", "route": "这条航线", "lead": "您看中的出发日期"}
    en_words = {"bag": "the baggage you added", "seat": "the seat you picked", "meal": "the meal you chose", "route": "this route", "lead": "your travel date"}

    def mention(a: str) -> str:
        words = zh_words if lang == "zh" else en_words
        for f in group_factors.get(a) or []:
            if f in words:
                return words[f]
        return "您看中的航班" if lang == "zh" else "the flight you picked"

    if lang == "zh":
        return {
            "reminder": {
                "subject": "您的航班还在等您",
                "body": f"您好，您刚才查看的航班还没有完成预订。{mention('reminder')}我们为您保留在购物车里，点击即可继续，只需一分钟。",
            },
            "price_lock": {
                "subject": "为您锁定当前票价 24 小时",
                "body": f"您好，票价可能随时变化。我们可以为您锁定当前价格 24 小时，{mention('price_lock')}也会一并保留。点击锁定，再慢慢决定。",
            },
            "agent_call": {
                "subject": "客服通话要点",
                "body": f"开场：确认对方刚才在预订航班，询问是否遇到问题（付款、价格、行李规定）。重点：{mention('agent_call')}；可以当场帮他完成预订或改到合适的日期。结束：留下直接回拨的电话。",
            },
        }
    return {
        "reminder": {
            "subject": "Your flight is still waiting",
            "body": f"Hi, you were close to booking. We kept {mention('reminder')} in your basket — it takes about a minute to finish.",
        },
        "price_lock": {
            "subject": "Lock today's fare for 24 hours",
            "body": f"Fares can change at any time. We can hold today's price for 24 hours, together with {mention('price_lock')}, so you can decide without the rush.",
        },
        "agent_call": {
            "subject": "Call script",
            "body": f"Open: confirm they were booking a flight and ask whether something stopped them (payment, price, baggage rules). Focus: {mention('agent_call')}; offer to finish the booking on the call or move it to a better date. Close: leave a direct call-back number.",
        },
    }


def safe_round(x: Optional[float], d: int = 2) -> Optional[float]:
    return None if x is None or (isinstance(x, float) and math.isnan(x)) else round(x, d)
