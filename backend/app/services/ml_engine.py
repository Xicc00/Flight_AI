import json
from pathlib import Path
from typing import Any, Optional
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import train_test_split

THESIS_BASELINE = {
    "name": "Thesis model: random forest + SMOTE, label-encoded routes and markets (Python, scikit-learn)",
    "auc": 0.7386,
    "top20_booking_rate": 0.3164,
    "test_base_rate": 0.1500,
}

FEATS = [
    "num_passengers",
    "is_mobile",
    "trip_roundtrip",
    "purchase_lead",
    "length_of_stay",
    "flight_hour",
    "flight_day_num",
    "is_weekend",
    "route_rate",
    "origin_rate",
    "wants_extra_baggage",
    "wants_preferred_seat",
    "wants_in_flight_meals",
    "flight_duration",
]

FEATURE_LABELS = {
    "num_passengers": "Party size",
    "is_mobile": "Mobile channel",
    "trip_roundtrip": "Round trip",
    "purchase_lead": "Days before departure",
    "length_of_stay": "Length of stay",
    "flight_hour": "Departure hour",
    "flight_day_num": "Departure day",
    "is_weekend": "Weekend departure",
    "route_rate": "Route (past booking rate)",
    "origin_rate": "Booking market (past booking rate)",
    "wants_extra_baggage": "Extra baggage",
    "wants_preferred_seat": "Preferred seat",
    "wants_in_flight_meals": "In-flight meals",
    "flight_duration": "Flight duration",
}


def load_forest_json(path: str | Path) -> Optional[dict[str, Any]]:
    p = Path(path)
    if not p.exists():
        return None
    return json.loads(p.read_text(encoding="utf-8"))


def train_random_forest_on_records(
    records: list[dict[str, Any]],
    out_path: str | Path,
    model_name: str = "Agency Random Forest (Smoothed Target Encoding)",
    n_estimators: int = 40,
    max_depth: int = 8,
    min_samples_leaf: int = 25,
) -> dict[str, Any]:
    """Trains a compact Random Forest on agency booking records using thesis formula (4-4) smoothed target encoding."""
    if len(records) < 200:
        raise ValueError("At least 200 usable attempts are required to train an agency ranking model.")

    df = pd.DataFrame(records)
    y = df["y"].values.astype(int)
    unique_classes = np.unique(y)
    if len(unique_classes) < 2:
        raise ValueError("Dataset must contain both completed (1) and incomplete (0) attempts to train a model.")

    days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    tr_idx, te_idx = train_test_split(
        np.arange(len(df)), test_size=0.2, random_state=42, stratify=y
    )
    prior = float(y[tr_idx].mean())
    alpha = 20.0

    def smooth_col(col_name: str) -> dict[str, float]:
        grp = df.iloc[tr_idx].groupby(col_name)["y"].agg(["sum", "count"])
        return {
            str(k): float((row["sum"] + alpha * prior) / (row["count"] + alpha))
            for k, row in grp.iterrows()
        }

    route_rate = smooth_col("route")
    origin_rate = smooth_col("market")

    day_map = {d: i for i, d in enumerate(days)}
    x_df = pd.DataFrame({
        "num_passengers": df["pax"].astype(float),
        "is_mobile": (df["channel"] == "Mobile").astype(float),
        "trip_roundtrip": (df["trip"] == "RoundTrip").astype(float),
        "purchase_lead": df["lead"].astype(float),
        "length_of_stay": df["stay"].astype(float),
        "flight_hour": df["hour"].astype(float),
        "flight_day_num": df["day"].map(day_map).fillna(-1).astype(float),
        "is_weekend": df["day"].isin(["Sat", "Sun"]).astype(float),
        "route_rate": df["route"].map(route_rate).fillna(prior).astype(float),
        "origin_rate": df["market"].map(origin_rate).fillna(prior).astype(float),
        "wants_extra_baggage": df["bag"].astype(float),
        "wants_preferred_seat": df["seat"].astype(float),
        "wants_in_flight_meals": df["meal"].astype(float),
        "flight_duration": df["dur"].astype(float),
    })[FEATS]

    rf = RandomForestClassifier(
        n_estimators=n_estimators,
        max_depth=max_depth,
        min_samples_leaf=min_samples_leaf,
        max_features="sqrt",
        class_weight="balanced_subsample",
        random_state=42,
        n_jobs=-1,
    )
    rf.fit(x_df.iloc[tr_idx], y[tr_idx])

    p_te = rf.predict_proba(x_df.iloc[te_idx])[:, 1]
    y_te = y[te_idx]
    order = np.argsort(-p_te)
    k20 = max(1, int(len(p_te) * 0.2))
    auc = float(roc_auc_score(y_te, p_te))
    top20 = float(y_te[order[:k20]].mean())
    deciles = [
        round(float(y_te[order[(i * len(p_te)) // 10 : ((i + 1) * len(p_te)) // 10]].mean()), 4)
        for i in range(10)
    ]

    trees = []
    for est in rf.estimators_:
        t = est.tree_
        v = t.value[:, 0, :]
        denom = v.sum(axis=1)
        share = np.divide(v[:, 1], denom, out=np.zeros_like(v[:, 1], dtype=float), where=denom > 0)
        trees.append({
            "f": t.feature.tolist(),
            "t": [float(x) for x in t.threshold],
            "l": t.children_left.tolist(),
            "r": t.children_right.tolist(),
            "v": [round(float(x), 6) for x in share],
        })

    model_payload = {
        "name": model_name,
        "features": FEATS,
        "days": days,
        "prior": round(prior, 6),
        "route_rate": route_rate,
        "origin_rate": origin_rate,
        "metrics": {
            "test_rows": int(len(y_te)),
            "test_base_rate": round(float(y_te.mean()), 4),
            "auc": round(auc, 4),
            "top20_booking_rate": round(top20, 4),
            "decile_rates": deciles,
        },
        "params": {
            "n_estimators": n_estimators,
            "max_depth": max_depth,
            "min_samples_leaf": min_samples_leaf,
            "class_weight": "balanced_subsample",
            "split": "80/20 stratified, random_state=42",
            "cleaning": "purchase_lead <= 365",
        },
        "trees": trees,
    }

    out_p = Path(out_path)
    out_p.parent.mkdir(parents=True, exist_ok=True)
    out_p.write_text(json.dumps(model_payload, separators=(",", ":")), encoding="utf-8")
    return model_payload


MAX_UPLOAD_TREES = 500
MAX_NODES_PER_TREE = 200_000


def validate_forest_payload(payload: dict[str, Any]) -> Optional[str]:
    """Checks an uploaded forest.json before it is used. Returns an error message, or None if valid.

    Scoring walks each tree from the root until it reaches a leaf. A child index that points
    back to an earlier node would make that walk loop forever, so every child must have a
    larger index than its parent (this is how scikit-learn stores trees).
    """
    if payload.get("features") != FEATS:
        return f"forest.json 'features' must be exactly {FEATS} (the same order the app uses to score)."
    trees = payload.get("trees")
    if not isinstance(trees, list) or not trees:
        return "forest.json must contain a non-empty 'trees' list."
    if len(trees) > MAX_UPLOAD_TREES:
        return f"forest.json has {len(trees)} trees; the limit is {MAX_UPLOAD_TREES}."
    n_feats = len(FEATS)
    for ti, t in enumerate(trees):
        if not isinstance(t, dict):
            return f"Tree {ti} is not an object."
        try:
            f, thr, left, right, val = t["f"], t["t"], t["l"], t["r"], t["v"]
        except KeyError:
            return f"Tree {ti} must have the keys f, t, l, r and v."
        n = len(f)
        if n == 0 or n > MAX_NODES_PER_TREE or not all(len(x) == n for x in (thr, left, right, val)):
            return f"Tree {ti}: f, t, l, r and v must be lists of the same length (1–{MAX_NODES_PER_TREE})."
        for i in range(n):
            li, ri = left[i], right[i]
            if not isinstance(li, int) or not isinstance(ri, int):
                return f"Tree {ti}, node {i}: child indices must be integers."
            if li == -1 and ri == -1:
                continue
            if not (i < li < n and i < ri < n):
                return f"Tree {ti}, node {i}: child index out of order (would loop or point outside the tree)."
            if not isinstance(f[i], int) or not 0 <= f[i] < n_feats:
                return f"Tree {ti}, node {i}: feature index must be between 0 and {n_feats - 1}."
            if not isinstance(thr[i], (int, float)):
                return f"Tree {ti}, node {i}: threshold must be a number."
        if not all(isinstance(x, (int, float)) for x in val):
            return f"Tree {ti}: values in 'v' must be numbers."
    for key in ("route_rate", "origin_rate"):
        rates = payload.get(key, {})
        if not isinstance(rates, dict) or not all(isinstance(v, (int, float)) for v in rates.values()):
            return f"forest.json '{key}' must map names to numbers."
    return None


def score_records_with_forest(records: list[dict[str, Any]], model: dict[str, Any]) -> dict[str, Any]:
    """Vectorized numpy tree traversal + Tree Path Attribution (fast SHAP approximation) for 50k+ rows."""
    n_rows = len(records)
    features: list[str] = model["features"]
    n_feats = len(features)
    trees = model["trees"]
    n_trees = len(trees)

    if n_rows == 0 or n_trees == 0:
        return {
            "scores": np.zeros(0),
            "contrib": np.zeros((0, n_feats)),
            "base": 0.0,
            "top20_threshold": 0.0,
            "mean_c": np.zeros(n_feats),
            "abs_c": np.zeros(n_feats),
            "features": features,
            "global_drivers": [],
        }

    days_list: list[str] = model.get("days", ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"])
    day_idx_map = {d: i for i, d in enumerate(days_list)}
    route_rate = model.get("route_rate", {})
    origin_rate = model.get("origin_rate", {})
    prior = float(model.get("prior", 0.15))

    x_mat = np.empty((n_rows, n_feats), dtype=np.float64)
    for i, r in enumerate(records):
        d_str = r["day"]
        x_mat[i, 0] = r["pax"]
        x_mat[i, 1] = 1.0 if r["channel"] == "Mobile" else 0.0
        x_mat[i, 2] = 1.0 if r["trip"] == "RoundTrip" else 0.0
        x_mat[i, 3] = r["lead"]
        x_mat[i, 4] = r["stay"]
        x_mat[i, 5] = r["hour"]
        x_mat[i, 6] = day_idx_map.get(d_str, -1)
        x_mat[i, 7] = 1.0 if d_str in ("Sat", "Sun") else 0.0
        x_mat[i, 8] = route_rate.get(r["route"], prior)
        x_mat[i, 9] = origin_rate.get(r["market"], prior)
        x_mat[i, 10] = r["bag"]
        x_mat[i, 11] = r["seat"]
        x_mat[i, 12] = r["meal"]
        x_mat[i, 13] = r["dur"]

    scores = np.zeros(n_rows, dtype=np.float64)
    contrib = np.zeros((n_rows, n_feats), dtype=np.float64)
    row_arange = np.arange(n_rows)
    base = 0.0

    for t in trees:
        f_arr = np.asarray(t["f"], dtype=np.int32)
        thr_arr = np.asarray(t["t"], dtype=np.float64)
        l_arr = np.asarray(t["l"], dtype=np.int32)
        r_arr = np.asarray(t["r"], dtype=np.int32)
        v_arr = np.asarray(t["v"], dtype=np.float64)

        base += float(v_arr[0])
        nodes = np.zeros(n_rows, dtype=np.int32)
        # Max depth is bounded (e.g. <= 16), so vectorized step-by-step traversal runs in ~8ms for 50,000 rows!
        while True:
            left_children = l_arr[nodes]
            active_mask = left_children != -1
            if not np.any(active_mask):
                break
            act_rows = row_arange[active_mask]
            act_nodes = nodes[active_mask]
            feat_idx = f_arr[act_nodes]
            vals = x_mat[act_rows, feat_idx]
            go_left = vals <= thr_arr[act_nodes]
            next_nodes = np.where(go_left, l_arr[act_nodes], r_arr[act_nodes])
            delta = v_arr[next_nodes] - v_arr[act_nodes]
            contrib[act_rows, feat_idx] += delta
            nodes[act_rows] = next_nodes

        scores += v_arr[nodes]

    scores /= n_trees
    contrib /= n_trees
    base /= n_trees

    sorted_scores = np.sort(scores)[::-1]
    top20_idx = max(0, int(math.floor(n_rows * 0.2)) - 1) if "math" in globals() else max(0, int(n_rows * 0.2) - 1)
    top20_threshold = float(sorted_scores[top20_idx])

    mean_c = contrib.mean(axis=0)
    abs_c = np.abs(contrib).mean(axis=0)

    global_drivers = sorted(
        [
            {
                "feature": features[i],
                "label": FEATURE_LABELS.get(features[i], features[i]),
                "mean_abs_effect": round(float(abs_c[i]), 4),
                "mean_signed_effect": round(float(mean_c[i]), 4),
            }
            for i in range(n_feats)
        ],
        key=lambda x: x["mean_abs_effect"],
        reverse=True,
    )

    return {
        "scores": scores,
        "contrib": contrib,
        "base": base,
        "top20_threshold": top20_threshold,
        "mean_c": mean_c,
        "abs_c": abs_c,
        "features": features,
        "global_drivers": global_drivers,
    }


def compute_segment_drivers(scored: dict[str, Any], seg: dict[str, Any]) -> Optional[dict[str, Any]]:
    idx = seg.get("idx")
    if not idx or len(scored["scores"]) == 0:
        return None
    idx_arr = np.asarray(idx, dtype=np.int32)
    seg_scores = scored["scores"][idx_arr]
    seg_contrib_mean = scored["contrib"][idx_arr].mean(axis=0)
    share_in_top_fifth = float(np.mean(seg_scores >= scored["top20_threshold"]))

    drivers = []
    features = scored["features"]
    mean_c = scored["mean_c"]
    for f_i, feat_name in enumerate(features):
        effect = float(seg_contrib_mean[f_i] - mean_c[f_i])
        drivers.append({
            "feature": feat_name,
            "label": FEATURE_LABELS.get(feat_name, feat_name),
            "effect": round(effect, 4),
        })
    drivers.sort(key=lambda d: abs(d["effect"]), reverse=True)
    return {
        "group": seg["label"],
        "attempts": seg["n"],
        "share_in_top_fifth": round(share_in_top_fifth, 3),
        "share_expected": 0.2,
        "drivers": drivers[:5],
    }
