"""Prediction and explanation: what is the chance that a booking attempt ends in a booking, and why?

The random forest gives a ranking score. Because it was trained with balanced class weights, the
raw score is not a probability, so it is calibrated on attempts with known outcomes (isotonic
regression): "of attempts that scored like this one, X% ended in a booking".

Reasons come from tree path attribution (a fast approximation of SHAP): each feature's push on the
score compared with a typical attempt, converted to percentage points of booking chance.
"""

from __future__ import annotations

from collections import Counter
from typing import Any, Optional

import numpy as np

from .ml_engine import FEATURE_LABELS, score_records_with_forest

DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

# Features shown as one reason (departure day is split into two model features).
REASON_GROUPS: list[tuple[str, list[str]]] = [
    ("route", ["route_rate"]),
    ("market", ["origin_rate"]),
    ("lead", ["purchase_lead"]),
    ("stay", ["length_of_stay"]),
    ("bag", ["wants_extra_baggage"]),
    ("seat", ["wants_preferred_seat"]),
    ("meal", ["wants_in_flight_meals"]),
    ("channel", ["is_mobile"]),
    ("trip", ["trip_roundtrip"]),
    ("party", ["num_passengers"]),
    ("hour", ["flight_hour"]),
    ("day", ["flight_day_num", "is_weekend"]),
    ("dur", ["flight_duration"]),
]

REASON_LABELS = {
    "route": "Route",
    "market": "Booking market",
    "lead": "Days before departure",
    "stay": "Length of stay",
    "bag": "Extra baggage",
    "seat": "Preferred seat",
    "meal": "In-flight meals",
    "channel": "Sales channel",
    "trip": "Trip type",
    "party": "Party size",
    "hour": "Departure time",
    "day": "Departure day",
    "dur": "Flight duration",
}

# Fields of one attempt and the raw value shown with its reason.
REASON_VALUE = {
    "route": "route",
    "market": "market",
    "lead": "lead",
    "stay": "stay",
    "bag": "bag",
    "seat": "seat",
    "meal": "meal",
    "channel": "channel",
    "trip": "trip",
    "party": "pax",
    "hour": "hour",
    "day": "day",
    "dur": "dur",
}


# --- calibration -----------------------------------------------------------------------------

def fit_calibration(scores: np.ndarray, outcomes: np.ndarray) -> dict[str, Any]:
    """Monotone map from model score to observed booking rate (isotonic regression)."""
    from sklearn.isotonic import IsotonicRegression

    scores = np.asarray(scores, dtype=float)
    outcomes = np.asarray(outcomes, dtype=float)
    iso = IsotonicRegression(y_min=0.0, y_max=1.0, out_of_bounds="clip", increasing=True)
    iso.fit(scores, outcomes)
    xs = np.asarray(iso.X_thresholds_, dtype=float)
    ys = np.asarray(iso.y_thresholds_, dtype=float)
    p = np.interp(scores, xs, ys)
    slope = float(np.polyfit(scores, p, 1)[0]) if len(scores) > 2 and np.ptp(scores) > 0 else 0.0
    mean_score = float(scores.mean()) if len(scores) else 0.0
    return {
        "x": xs.tolist(),
        "y": ys.tolist(),
        "slope": max(slope, 1e-6),
        "mean_score": mean_score,
        "ref_p": float(np.interp(mean_score, xs, ys)),
        "base_rate": float(outcomes.mean()) if len(outcomes) else 0.0,
        "rows": int(len(scores)),
    }


def apply_calibration(cal: dict[str, Any], scores: np.ndarray) -> np.ndarray:
    return np.interp(np.asarray(scores, dtype=float), np.asarray(cal["x"]), np.asarray(cal["y"]))


def reliability(p: np.ndarray, y: np.ndarray, bins: int = 10) -> dict[str, Any]:
    """Predicted vs observed booking rate in equal-size groups, plus Brier score and calibration error."""
    p = np.asarray(p, dtype=float)
    y = np.asarray(y, dtype=float)
    n = len(p)
    if n == 0:
        return {"bins": [], "brier": None, "ece": None}
    order = np.argsort(p)
    out = []
    ece = 0.0
    for i in range(bins):
        sl = order[(i * n) // bins : ((i + 1) * n) // bins]
        if len(sl) == 0:
            continue
        pred, obs = float(p[sl].mean()), float(y[sl].mean())
        ece += abs(pred - obs) * len(sl) / n
        out.append({"predicted": round(pred, 4), "observed": round(obs, 4), "rows": int(len(sl))})
    return {"bins": out, "brier": round(float(np.mean((p - y) ** 2)), 5), "ece": round(ece, 4)}


def gains_curve(scores: np.ndarray, y: np.ndarray, points: int = 20) -> list[dict[str, float]]:
    """Share of all bookings found when attempts are taken in score order (the model's ranking power)."""
    scores = np.asarray(scores, dtype=float)
    y = np.asarray(y, dtype=float)
    n = len(scores)
    total = float(y.sum())
    if n == 0 or total == 0:
        return []
    order = np.argsort(-scores)
    cum = np.cumsum(y[order])
    out = [{"share_attempts": 0.0, "share_bookings": 0.0}]
    for i in range(1, points + 1):
        k = max(1, int(round(n * i / points)))
        out.append({"share_attempts": round(k / n, 4), "share_bookings": round(float(cum[k - 1]) / total, 4)})
    return out


# --- reasons ---------------------------------------------------------------------------------

def _feature_index(features: list[str]) -> dict[str, int]:
    return {f: i for i, f in enumerate(features)}


def reasons_for_row(
    contrib_row: np.ndarray,
    mean_c: np.ndarray,
    features: list[str],
    record: dict[str, Any],
    scale: float,
) -> list[dict[str, Any]]:
    """Each factor's effect on booking chance (percentage points) compared with a typical attempt."""
    fi = _feature_index(features)
    out = []
    for key, feats in REASON_GROUPS:
        raw = sum(float(contrib_row[fi[f]] - mean_c[fi[f]]) for f in feats if f in fi)
        out.append({
            "factor": key,
            "label": REASON_LABELS[key],
            "value": record.get(REASON_VALUE[key]),
            "effect": round(raw * scale, 4),
        })
    out.sort(key=lambda r: abs(r["effect"]), reverse=True)
    return out


def row_scale(score: float, p: float, cal: dict[str, Any]) -> float:
    """Factor that turns score points into booking-chance points for one attempt.

    Uses the slope between this attempt and a typical one on the calibration curve, so the reasons
    add up to the difference between the two booking chances; falls back to the overall slope.
    """
    ds = score - cal["mean_score"]
    if abs(ds) > 0.01:
        secant = (p - cal["ref_p"]) / ds
        if secant > 0:
            return float(secant)
    return float(cal["slope"])


def explain_attempt(ctx: dict[str, Any], idx: int) -> dict[str, Any]:
    scored = ctx["scored"]
    rec = ctx["records"][idx]
    score = float(scored["scores"][idx])
    p = float(ctx["p"][idx])
    scale = row_scale(score, p, ctx["cal"])
    reasons = reasons_for_row(scored["contrib"][idx], scored["mean_c"], scored["features"], rec, scale)
    rank = float((ctx["p"] < p).mean())
    return {
        "idx": idx,
        "attempt": public_record(rec),
        "booked": int(rec["y"]),
        "chance": round(p, 4),
        "typical_chance": round(ctx["cal"]["ref_p"], 4),
        "percentile": round(rank, 4),
        "reasons": reasons,
        "other": round(p - ctx["cal"]["ref_p"] - sum(r["effect"] for r in reasons), 4),
    }


def top_reasons(ctx: dict[str, Any], idx: int, k: int = 3) -> list[dict[str, Any]]:
    scored = ctx["scored"]
    score = float(scored["scores"][idx])
    scale = row_scale(score, float(ctx["p"][idx]), ctx["cal"])
    rs = reasons_for_row(scored["contrib"][idx], scored["mean_c"], scored["features"], ctx["records"][idx], scale)
    return rs[:k]


def public_record(rec: dict[str, Any]) -> dict[str, Any]:
    keys = ("pax", "channel", "trip", "lead", "stay", "hour", "day", "route", "market", "bag", "seat", "meal", "dur", "ts", "vid", "rev")
    return {k: rec.get(k) for k in keys}


# --- global effects ----------------------------------------------------------------------------

def global_effects(ctx: dict[str, Any], top_values: int = 10) -> list[dict[str, Any]]:
    """For each factor: average effect on booking chance (points) per value group, like a SHAP summary."""
    scored = ctx["scored"]
    records = ctx["records"]
    features = scored["features"]
    fi = _feature_index(features)
    contrib = scored["contrib"]
    mean_c = scored["mean_c"]
    scale = float(ctx["cal"]["slope"])
    n = len(records)
    out = []
    for key, feats in REASON_GROUPS:
        cols = [fi[f] for f in feats if f in fi]
        if not cols:
            continue
        eff = (contrib[:, cols] - mean_c[cols]).sum(axis=1) * scale
        if key in ("route", "market"):
            labels = [r[key] for r in records]
            keep = {v for v, _ in Counter(labels).most_common(top_values)}
            labels = [v if v in keep else None for v in labels]
            order = [v for v, _ in Counter(v for v in labels if v).most_common()]
        else:
            labels = [r["d"][key] for r in records]
            order = None
        groups: dict[str, list[int]] = {}
        for i, v in enumerate(labels):
            if v is None:
                continue
            groups.setdefault(v, []).append(i)
        if order is None:
            from .analytics_engine import DIMS_META

            meta_order = DIMS_META.get(key, {}).get("order") or sorted(groups)
            order = [v for v in meta_order if v in groups] + [v for v in groups if v not in meta_order]
        buckets = []
        for v in order:
            ix = np.asarray(groups[v], dtype=np.int64)
            buckets.append({
                "value": v,
                "attempts": int(len(ix)),
                "effect": round(float(eff[ix].mean()), 4),
                "booking_rate": round(float(np.mean([records[i]["y"] for i in groups[v]])), 4),
            })
        spread = max(b["effect"] for b in buckets) - min(b["effect"] for b in buckets) if buckets else 0.0
        out.append({
            "factor": key,
            "label": REASON_LABELS[key],
            "importance": round(float(np.abs(eff).mean()), 4),
            "spread": round(spread, 4),
            "buckets": buckets,
            "rows": n,
        })
    out.sort(key=lambda x: x["importance"], reverse=True)
    return out


# --- building the context --------------------------------------------------------------------

def build_context(ds: dict[str, Any], scored: dict[str, Any]) -> dict[str, Any]:
    """Everything prediction pages need for one dataset + model, computed once and cached."""
    scores = np.asarray(scored["scores"], dtype=float)
    y = np.asarray([r["y"] for r in ds["records"]], dtype=float)
    cal = fit_calibration(scores, y)
    p = apply_calibration(cal, scores)
    return {"records": ds["records"], "scored": scored, "cal": cal, "p": p, "y": y}


# --- one attempt (what-if) and files without outcomes ---------------------------------------------

ATTEMPT_FIELDS = {
    "pax": (int, 1, 9),
    "lead": (float, 0, 365),
    "stay": (float, 0, 400),
    "hour": (int, 0, 23),
    "dur": (float, 0.5, 20),
    "bag": (int, 0, 1),
    "seat": (int, 0, 1),
    "meal": (int, 0, 1),
}


def attempt_from_input(data: dict[str, Any]) -> dict[str, Any]:
    """Validates a what-if attempt. Raises ValueError with a readable message."""
    from .analytics_engine import compute_dim_buckets

    rec: dict[str, Any] = {}
    for k, (typ, lo, hi) in ATTEMPT_FIELDS.items():
        if k not in data:
            raise ValueError(f"Missing field: {k}")
        try:
            v = typ(data[k])
        except (TypeError, ValueError):
            raise ValueError(f"{k} must be a number")
        if not lo <= v <= hi:
            raise ValueError(f"{k} must be between {lo} and {hi}")
        rec[k] = v
    channel = str(data.get("channel", "Internet"))
    trip = str(data.get("trip", "RoundTrip"))
    day = str(data.get("day", "Mon"))
    if channel not in ("Internet", "Mobile"):
        raise ValueError("channel must be Internet or Mobile")
    if trip not in ("RoundTrip", "OneWay", "CircleTrip"):
        raise ValueError("trip must be RoundTrip, OneWay or CircleTrip")
    if day not in DAYS:
        raise ValueError("day must be Mon … Sun")
    rec.update({
        "channel": channel,
        "trip": trip,
        "day": day,
        "route": str(data.get("route", ""))[:16],
        "market": str(data.get("market", ""))[:60],
        "y": 0,
        "rev": None,
        "ts": None,
        "vid": None,
    })
    rec["d"] = compute_dim_buckets(rec)
    return rec


def score_new_records(records: list[dict[str, Any]], forest: dict[str, Any], ctx: dict[str, Any]) -> dict[str, Any]:
    """Scores attempts with no known outcome, using the calibration and typical attempt of the labelled data."""
    s = score_records_with_forest(records, forest)
    p = apply_calibration(ctx["cal"], s["scores"])
    ref_mean_c = ctx["scored"]["mean_c"]
    rows = []
    for i, rec in enumerate(records):
        scale = row_scale(float(s["scores"][i]), float(p[i]), ctx["cal"])
        rows.append({
            "chance": float(p[i]),
            "reasons": reasons_for_row(s["contrib"][i], ref_mean_c, s["features"], rec, scale),
        })
    return {"p": p, "rows": rows, "typical_chance": ctx["cal"]["ref_p"]}


def feature_label(feature: str) -> str:
    return FEATURE_LABELS.get(feature, feature)


def similar_outcome(ctx: dict[str, Any], p: float, width: float = 0.03) -> Optional[dict[str, Any]]:
    """How attempts with a similar booking chance actually ended (a sanity check users can read)."""
    mask = np.abs(ctx["p"] - p) <= width
    n = int(mask.sum())
    if n < 30:
        return None
    return {"attempts": n, "booked": int(ctx["y"][mask].sum()), "rate": round(float(ctx["y"][mask].mean()), 4)}
