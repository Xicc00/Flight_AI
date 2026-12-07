import json
from pathlib import Path
from typing import Any, Optional

from ..models import DatasetSnapshot, TrainedModel, Workspace
from .analytics_engine import parse_and_validate_dataset
from .ml_engine import load_forest_json, score_records_with_forest
from .predict import build_context

# Bounded in-memory LRU-like dict keyed by (dataset_id, min_n, weeks) and (dataset_id, min_n, model_id)
_DATASET_CACHE: dict[tuple[int, int, float], dict[str, Any]] = {}
_SCORE_CACHE: dict[tuple[int, int, int], dict[str, Any]] = {}
_PRED_CACHE: dict[tuple[int, int, int], dict[str, Any]] = {}


_LEGACY_SIMULATED_NAMES = {"ota_telemetry_enriched_6k.csv"}


def is_simulated_snapshot(snap: DatasetSnapshot) -> bool:
    """True for the code-generated demo dataset (its rates are set by the generator, not observed)."""
    try:
        mapping = json.loads(snap.column_mapping_json or "{}")
    except Exception:
        mapping = {}
    return bool(mapping.get("_simulated")) or (snap.name or "") in _LEGACY_SIMULATED_NAMES


def invalidate_dataset_cache(dataset_id: int) -> None:
    for k in list(_DATASET_CACHE.keys()):
        if k[0] == dataset_id:
            _DATASET_CACHE.pop(k, None)
    for k in list(_SCORE_CACHE.keys()):
        if k[0] == dataset_id:
            _SCORE_CACHE.pop(k, None)
    for k in list(_PRED_CACHE.keys()):
        if k[0] == dataset_id:
            _PRED_CACHE.pop(k, None)


def get_parsed_dataset(snap: DatasetSnapshot) -> dict[str, Any]:
    key = (snap.id, snap.min_n, round(float(snap.weeks_covered), 3))
    cached = _DATASET_CACHE.get(key)
    if cached is not None:
        return cached

    p = Path(snap.file_path)
    if not p.exists():
        return {
            "blocked": True,
            "checks": [{"id": "C1", "level": "error", "title": "Dataset file missing", "detail": f"File not found: {snap.file_path}"}],
            "total_rows": 0,
            "records": [],
        }

    raw_bytes = p.read_bytes()
    try:
        mapping = json.loads(snap.column_mapping_json or "{}")
    except Exception:
        mapping = {}

    # Use normalizer when custom mapping was used (non-BA exports), keep strict exact check when unmapped raw check needed
    use_norm = bool(mapping.get("_normalize_values", False))
    clean_map = {k: v for k, v in mapping.items() if not k.startswith("_")}
    parsed = parse_and_validate_dataset(
        raw_bytes,
        min_n=snap.min_n,
        weeks=snap.weeks_covered,
        custom_mapping=clean_map if clean_map else None,
        use_value_normalizer=use_norm,
    )
    simulated = is_simulated_snapshot(snap)
    parsed["simulated"] = simulated
    if simulated and parsed.get("cross_device_stats"):
        parsed["cross_device_stats"]["simulated"] = True
    if len(_DATASET_CACHE) > 12:
        _DATASET_CACHE.pop(next(iter(_DATASET_CACHE)))
    _DATASET_CACHE[key] = parsed
    return parsed


def get_scored_dataset(snap: DatasetSnapshot, model_row: Optional[TrainedModel]) -> tuple[Optional[dict[str, Any]], Optional[dict[str, Any]]]:
    if not model_row:
        return None, None
    ds = get_parsed_dataset(snap)
    if ds.get("blocked") or not ds.get("records"):
        return None, None

    forest = load_forest_json(model_row.model_path)
    if not forest:
        return None, None

    skey = (snap.id, snap.min_n, model_row.id)
    scored = _SCORE_CACHE.get(skey)
    if scored is None:
        scored = score_records_with_forest(ds["records"], forest)
        if len(_SCORE_CACHE) > 12:
            _SCORE_CACHE.pop(next(iter(_SCORE_CACHE)))
        _SCORE_CACHE[skey] = scored
    return forest, scored


def get_prediction_context(snap: DatasetSnapshot, model_row: Optional[TrainedModel]) -> tuple[Optional[dict[str, Any]], Optional[dict[str, Any]]]:
    """(forest, context) with calibrated booking chances for every attempt, or (None, None)."""
    forest, scored = get_scored_dataset(snap, model_row)
    if scored is None or model_row is None:
        return None, None
    ds = get_parsed_dataset(snap)
    key = (snap.id, snap.min_n, model_row.id)
    ctx = _PRED_CACHE.get(key)
    if ctx is None:
        ys = {int(r["y"]) for r in ds["records"]}
        if ys != {0, 1}:
            return forest, None
        ctx = build_context(ds, scored)
        if len(_PRED_CACHE) > 8:
            _PRED_CACHE.pop(next(iter(_PRED_CACHE)))
        _PRED_CACHE[key] = ctx
    return forest, ctx
