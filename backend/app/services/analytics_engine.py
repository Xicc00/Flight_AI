import csv
import io
import math
import re
from datetime import datetime
from typing import Any, Optional

from .schema_mapper import (
    CANONICAL_OPTIONAL,
    CANONICAL_REQUIRED,
    auto_detect_mapping,
    decode_csv_bytes,
    normalize_binary_value,
    normalize_channel_value,
    normalize_day_value,
    normalize_trip_value,
)

DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
ALPHA_CLEAR = 0.01
LIFTS = [0.10, 0.15, 0.20, 0.25, 0.30]
MAX_WEEKS = 8

DIMS_META: dict[str, dict[str, Any]] = {
    "channel": {"label": "Sales channel", "lever": "checkout", "order": ["Internet", "Mobile"]},
    "bag": {"label": "Extra baggage", "lever": "addon", "order": ["Added", "Not added"]},
    "seat": {"label": "Preferred seat", "lever": "addon", "order": ["Added", "Not added"]},
    "meal": {"label": "In-flight meals", "lever": "addon", "order": ["Added", "Not added"]},
    "trip": {"label": "Trip type", "lever": "context", "order": ["RoundTrip", "OneWay", "CircleTrip"]},
    "party": {
        "label": "Party size",
        "lever": "context",
        "order": ["1 traveler", "2 travelers", "3–4 travelers", "5+ travelers"],
    },
    "lead": {
        "label": "Days before departure",
        "lever": "context",
        "order": ["0–7 days", "8–30 days", "31–60 days", "61–120 days", "121–365 days"],
    },
    "stay": {
        "label": "Length of stay",
        "lever": "context",
        "order": ["0–3 days", "4–7 days", "8–14 days", "15–30 days", "31+ days"],
    },
    "dur": {
        "label": "Flight duration",
        "lever": "context",
        "order": ["Up to 6 h", "6–8 h", "Over 8 h"],
    },
    "day": {"label": "Departure day", "lever": "context", "order": DAYS},
    "hour": {"label": "Departure time", "lever": "context", "order": ["00–05", "06–11", "12–17", "18–23"]},
    "route": {"label": "Route", "lever": "context", "order": None},
    "market": {"label": "Booking market", "lever": "context", "order": None},
}

COMBO_INNER = ["bag", "seat", "meal"]
LEVER_LABEL = {
    "checkout": "Checkout lever",
    "addon": "Add-on choice",
    "context": "Traveler context",
}


def fmt_int(x: Any) -> str:
    return f"{int(round(float(x))):,}"


def fmt_pct(x: float, decimals: int = 1) -> str:
    return f"{100.0 * x:.{decimals}f}%"


def raw_filter_expr(dim_key: str, val: str) -> str:
    if dim_key == "channel":
        return f"sales_channel = {val}"
    if dim_key == "bag":
        return f"wants_extra_baggage = {1 if val == 'Added' else 0}"
    if dim_key == "seat":
        return f"wants_preferred_seat = {1 if val == 'Added' else 0}"
    if dim_key == "meal":
        return f"wants_in_flight_meals = {1 if val == 'Added' else 0}"
    if dim_key == "trip":
        return f"trip_type = {val}"
    if dim_key == "party":
        return {
            "1 traveler": "num_passengers = 1",
            "2 travelers": "num_passengers = 2",
            "3–4 travelers": "num_passengers 3 to 4",
            "5+ travelers": "num_passengers ≥ 5",
        }.get(val, f"num_passengers = {val}")
    if dim_key == "lead":
        return f"purchase_lead {val.replace(' days', '').replace('–', ' to ')}"
    if dim_key == "stay":
        return "length_of_stay ≥ 31" if val == "31+ days" else f"length_of_stay {val.replace(' days', '').replace('–', ' to ')}"
    if dim_key == "dur":
        return {
            "Up to 6 h": "flight_duration ≤ 6",
            "6–8 h": "flight_duration > 6 and ≤ 8",
            "Over 8 h": "flight_duration > 8",
        }.get(val, val)
    if dim_key == "day":
        return f"flight_day = {val}"
    if dim_key == "hour":
        return f"flight_hour {val.replace('–', ' to ')}"
    if dim_key == "route":
        return f"route = {val}"
    if dim_key == "market":
        return f"booking_origin = {val}"
    return f"{dim_key} = {val}"


def compute_dim_buckets(r: dict[str, Any]) -> dict[str, str]:
    pax = r["pax"]
    lead = r["lead"]
    stay = r["stay"]
    dur = r["dur"]
    hour = r["hour"]
    return {
        "channel": r["channel"],
        "bag": "Added" if r["bag"] else "Not added",
        "seat": "Added" if r["seat"] else "Not added",
        "meal": "Added" if r["meal"] else "Not added",
        "trip": r["trip"],
        "party": "1 traveler" if pax == 1 else ("2 travelers" if pax == 2 else ("3–4 travelers" if pax <= 4 else "5+ travelers")),
        "lead": "0–7 days" if lead <= 7 else ("8–30 days" if lead <= 30 else ("31–60 days" if lead <= 60 else ("61–120 days" if lead <= 120 else "121–365 days"))),
        "stay": "0–3 days" if stay <= 3 else ("4–7 days" if stay <= 7 else ("8–14 days" if stay <= 14 else ("15–30 days" if stay <= 30 else "31+ days"))),
        "dur": "Up to 6 h" if dur <= 6 else ("6–8 h" if dur <= 8 else "Over 8 h"),
        "day": r["day"],
        "hour": "00–05" if hour <= 5 else ("06–11" if hour <= 11 else ("12–17" if hour <= 17 else "18–23")),
        "route": r["route"],
        "market": r["market"],
    }


def wilson_ci(b: int, n: int, z: float = 1.959964) -> list[float]:
    if n <= 0:
        return [0.0, 0.0]
    p = b / n
    denom = 1.0 + (z * z) / n
    center = (p + (z * z) / (2.0 * n)) / denom
    half = z * math.sqrt((p * (1.0 - p)) / n + (z * z) / (4.0 * n * n)) / denom
    return [max(0.0, center - half), min(1.0, center + half)]


def two_prop_ztest(b1: int, n1: int, b2: int, n2: int) -> tuple[float, float]:
    if n1 <= 0 or n2 <= 0 or (n1 + n2) <= 0:
        return 0.0, 1.0
    pp = (b1 + b2) / (n1 + n2)
    se_sq = pp * (1.0 - pp) * (1.0 / n1 + 1.0 / n2)
    if se_sq <= 0.0:
        return 0.0, 1.0
    se = math.sqrt(se_sq)
    z = (b1 / n1 - b2 / n2) / se
    p_val = math.erfc(abs(z) / math.sqrt(2.0))
    return z, p_val


def sample_size_per_group(p1: float, relative_lift: float) -> int:
    if p1 <= 0.0 or relative_lift <= 0.0:
        return 999999999
    p2 = min(0.999, p1 * (1.0 + relative_lift))
    h = abs(2.0 * math.asin(math.sqrt(p2)) - 2.0 * math.asin(math.sqrt(p1)))
    if h <= 0.0:
        return 999999999
    return int(math.ceil(2.0 * (((1.959964 + 0.841621) / h) ** 2)))


def compute_feasibility(rate: float, seg_n: int, weeks_covered: float, lift: float) -> dict[str, Any]:
    per_group = sample_size_per_group(rate, lift)
    weekly = seg_n / max(0.1, weeks_covered)
    weeks_needed = int(math.ceil((2.0 * per_group) / weekly)) if weekly > 0 else 999
    return {
        "relative_lift": lift,
        "target_rate": min(0.999, rate * (1.0 + lift)),
        "per_group": per_group,
        "total": 2 * per_group,
        "weekly_attempts": int(round(weekly)),
        "weeks": weeks_needed,
        "feasible": weeks_needed <= MAX_WEEKS,
    }


def check_srm(control_n: int, variant_n: int, expected_Variant_ratio: float = 0.5) -> dict[str, Any]:
    """Sample Ratio Mismatch (SRM) Chi-Square check — industry standard in Eppo / Optimizely / Statsig."""
    total = control_n + variant_n
    if total <= 0:
        return {"srm_detected": False, "p_value": 1.0, "observed_variant_share": 0.5}
    exp_v = total * expected_Variant_ratio
    exp_c = total * (1.0 - expected_Variant_ratio)
    chi2 = ((control_n - exp_c) ** 2) / exp_c + ((variant_n - exp_v) ** 2) / exp_v
    # For df=1, p-value of chi-square is erfc(sqrt(chi2 / 2))
    p_val = math.erfc(math.sqrt(chi2 / 2.0))
    return {
        "srm_detected": p_val < 0.01,
        "p_value": round(p_val, 5),
        "observed_variant_share": round(variant_n / total, 4),
    }


def evaluate_experiment_result(cn: int, cb: int, vn: int, vb: int) -> dict[str, Any]:
    cr = cb / cn if cn > 0 else 0.0
    vr = vb / vn if vn > 0 else 0.0
    z, p_val = two_prop_ztest(vb, vn, cb, cn)
    rel_lift = (vr / cr - 1.0) if cr > 0 else 0.0
    abs_diff = vr - cr
    # 95% CI on absolute difference (unpooled Wald SE)
    se_diff = math.sqrt((cr * (1 - cr)) / max(1, cn) + (vr * (1 - vr)) / max(1, vn))
    ci_abs = [round(abs_diff - 1.959964 * se_diff, 5), round(abs_diff + 1.959964 * se_diff, 5)]
    if p_val < 0.05:
        verdict = "Variant won" if vr > cr else "Variant lost"
    else:
        verdict = "No clear difference"
    srm = check_srm(cn, vn)
    return {
        "control_rate": round(cr, 5),
        "variant_rate": round(vr, 5),
        "absolute_diff": round(abs_diff, 5),
        "relative_lift": round(rel_lift, 4),
        "z_score": round(z, 3),
        "p_value": round(p_val, 5),
        "ci95_diff": ci_abs,
        "verdict": verdict,
        "srm": srm,
    }


_SLASH_DATE_RE = re.compile(r"^\s*(\d{1,2})/(\d{1,2})/(\d{4})")


def _detect_day_first(values: list[str]) -> bool:
    """Decides once per file whether dates like 03/04/2026 are day/month or month/day.

    If any value has a first part above 12 (e.g. 25/04/2026) the file is day-first; if any has
    a second part above 12 it is month-first. With no clue, month-first is assumed.
    """
    for v in values:
        m = _SLASH_DATE_RE.match(v)
        if not m:
            continue
        a, b = int(m.group(1)), int(m.group(2))
        if a > 12 >= b:
            return True
        if b > 12 >= a:
            return False
    return False


def _parse_iso_timestamp(val: str, day_first: bool = False) -> Optional[datetime]:
    s = val.strip()
    if not s:
        return None
    slash = ("%d/%m/%Y", "%d/%m/%Y %H:%M:%S", "%d/%m/%Y %H:%M") if day_first else ("%m/%d/%Y", "%m/%d/%Y %H:%M:%S", "%m/%d/%Y %H:%M")
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d") + slash:
        try:
            return datetime.strptime(s[:19], fmt)
        except ValueError:
            continue
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00")).replace(tzinfo=None)
    except Exception:
        return None


def parse_and_validate_dataset(
    raw_bytes: bytes,
    min_n: int = 300,
    weeks: float = 4.0,
    custom_mapping: Optional[dict[str, Optional[str]]] = None,
    use_value_normalizer: bool = False,
) -> dict[str, Any]:
    text = decode_csv_bytes(raw_bytes)
    reader = csv.reader(io.StringIO(text))
    all_rows = [r for r in reader if not (len(r) == 1 and r[0] == "")]
    checks: list[dict[str, str]] = []

    if not all_rows:
        return {
            "blocked": True,
            "checks": [{"id": "C1", "level": "error", "title": "File is empty", "detail": "No rows were found in this file."}],
            "total_rows": 0,
            "records": [],
        }

    raw_headers = [h.strip().lstrip("\ufeff") for h in all_rows[0]]
    lower_lookup = {h.lower(): idx for idx, h in enumerate(raw_headers)}

    # Resolve column mapping
    auto_map = auto_detect_mapping(raw_headers)
    final_map: dict[str, Optional[str]] = {}
    for col in CANONICAL_REQUIRED + CANONICAL_OPTIONAL:
        chosen = (custom_mapping or {}).get(col)
        if chosen and chosen in raw_headers:
            final_map[col] = chosen
        elif col in lower_lookup:
            # Exact case-insensitive match takes precedence
            final_map[col] = raw_headers[lower_lookup[col]]
        else:
            final_map[col] = auto_map.get(col)

    col_idx: dict[str, int] = {}
    missing_cols: list[str] = []
    for col in CANONICAL_REQUIRED:
        mapped_header = final_map.get(col)
        if mapped_header and mapped_header in raw_headers:
            col_idx[col] = raw_headers.index(mapped_header)
        elif mapped_header and mapped_header.lower() in lower_lookup:
            col_idx[col] = lower_lookup[mapped_header.lower()]
        else:
            missing_cols.append(col)

    for col in CANONICAL_OPTIONAL:
        mapped_header = final_map.get(col)
        if mapped_header and mapped_header in raw_headers:
            col_idx[col] = raw_headers.index(mapped_header)
        elif mapped_header and mapped_header.lower() in lower_lookup:
            col_idx[col] = lower_lookup[mapped_header.lower()]

    total_rows = len(all_rows) - 1
    if missing_cols:
        checks.append({
            "id": "C1",
            "level": "error",
            "title": "Required columns missing",
            "detail": f"Missing: {', '.join(missing_cols)}. Rename the columns in the export or map them before uploading.",
        })
        return {
            "blocked": True,
            "checks": checks,
            "total_rows": total_rows,
            "records": [],
            "column_mapping": final_map,
        }

    checks.append({
        "id": "C1",
        "level": "pass",
        "title": "Required columns present",
        "detail": f"All {len(CANONICAL_REQUIRED)} required columns found.",
    })

    records: list[dict[str, Any]] = []
    missing_by: dict[str, int] = {}
    bad_outcome = 0
    range_issues: dict[str, int] = {}
    lead_over = 0
    seen_rows: set[str] = set()
    dups = 0

    timestamps: list[datetime] = []
    visitor_channels: dict[str, dict[str, bool]] = {}
    revenue_values: list[float] = []

    has_ts_col = "attempt_timestamp" in col_idx
    ts_day_first = False
    if has_ts_col:
        ts_ix = col_idx["attempt_timestamp"]
        ts_day_first = _detect_day_first([r[ts_ix] for r in all_rows[1:2001] if ts_ix < len(r)])
    has_vid_col = "visitor_id" in col_idx
    has_rev_col = "booking_value" in col_idx

    def bump(d: dict[str, int], k: str) -> None:
        d[k] = d.get(k, 0) + 1

    for i in range(1, len(all_rows)):
        a = all_rows[i]
        if len(a) == 1 and a[0] == "":
            continue

        def get_val(c: str) -> str:
            ix = col_idx[c]
            return a[ix].strip() if ix < len(a) else ""

        miss = False
        for c in CANONICAL_REQUIRED:
            if get_val(c) == "":
                bump(missing_by, c)
                miss = True

        row_sig = ",".join(a)
        if row_sig in seen_rows:
            dups += 1
        else:
            seen_rows.add(row_sig)

        if miss:
            continue

        y_raw = get_val("booking_complete")
        if use_value_normalizer:
            y_raw = normalize_binary_value(y_raw)
        if y_raw not in ("0", "1"):
            bad_outcome += 1
            continue

        ch_raw = normalize_channel_value(get_val("sales_channel")) if use_value_normalizer else get_val("sales_channel")
        tr_raw = normalize_trip_value(get_val("trip_type")) if use_value_normalizer else get_val("trip_type")
        dy_raw = normalize_day_value(get_val("flight_day")) if use_value_normalizer else get_val("flight_day")
        bag_raw = normalize_binary_value(get_val("wants_extra_baggage")) if use_value_normalizer else get_val("wants_extra_baggage")
        seat_raw = normalize_binary_value(get_val("wants_preferred_seat")) if use_value_normalizer else get_val("wants_preferred_seat")
        meal_raw = normalize_binary_value(get_val("wants_in_flight_meals")) if use_value_normalizer else get_val("wants_in_flight_meals")

        try:
            pax_f = float(get_val("num_passengers"))
            pax_ok = pax_f.is_integer() and 1 <= int(pax_f) <= 9
            pax = int(pax_f) if pax_ok else -1
        except ValueError:
            pax_ok = False
            pax = -1

        try:
            lead = float(get_val("purchase_lead"))
            lead_ok = math.isfinite(lead) and lead >= 0
        except ValueError:
            lead = -1.0
            lead_ok = False

        try:
            stay = float(get_val("length_of_stay"))
            stay_ok = math.isfinite(stay) and stay >= 0
        except ValueError:
            stay = -1.0
            stay_ok = False

        try:
            hour_f = float(get_val("flight_hour"))
            hour_ok = hour_f.is_integer() and 0 <= int(hour_f) <= 23
            hour = int(hour_f) if hour_ok else -1
        except ValueError:
            hour_ok = False
            hour = -1

        try:
            dur = float(get_val("flight_duration"))
            dur_ok = math.isfinite(dur) and dur > 0
        except ValueError:
            dur = -1.0
            dur_ok = False

        bad = False
        if not pax_ok:
            bump(range_issues, "num_passengers 1–9")
            bad = True
        if ch_raw not in ("Internet", "Mobile"):
            bump(range_issues, "sales_channel Internet/Mobile")
            bad = True
        if tr_raw not in ("RoundTrip", "OneWay", "CircleTrip"):
            bump(range_issues, "trip_type RoundTrip/OneWay/CircleTrip")
            bad = True
        if not lead_ok:
            bump(range_issues, "purchase_lead ≥ 0")
            bad = True
        if not stay_ok:
            bump(range_issues, "length_of_stay ≥ 0")
            bad = True
        if not hour_ok:
            bump(range_issues, "flight_hour 0–23")
            bad = True
        if dy_raw not in DAYS:
            bump(range_issues, "flight_day Mon–Sun")
            bad = True

        for raw_flag, col_name in (
            (bag_raw, "wants_extra_baggage"),
            (seat_raw, "wants_preferred_seat"),
            (meal_raw, "wants_in_flight_meals"),
        ):
            if raw_flag not in ("0", "1"):
                bump(range_issues, f"{col_name} 0/1")
                bad = True

        if not dur_ok:
            bump(range_issues, "flight_duration > 0")
            bad = True

        if bad:
            continue

        if lead > 365:
            lead_over += 1
            continue

        y_int = int(y_raw)
        rev_val: Optional[float] = None
        if has_rev_col:
            rv_str = get_val("booking_value").replace("$", "").replace(",", "")
            try:
                rv = float(rv_str)
                if rv > 0:
                    rev_val = rv
                    if y_int == 1:
                        revenue_values.append(rv)
            except ValueError:
                pass

        ts_str: Optional[str] = None
        if has_ts_col:
            dt = _parse_iso_timestamp(get_val("attempt_timestamp"), ts_day_first)
            if dt:
                timestamps.append(dt)
                ts_str = dt.strftime("%Y-%m-%d")

        vid_str: Optional[str] = None
        if has_vid_col:
            vid_raw = get_val("visitor_id")
            if vid_raw:
                vid_str = vid_raw
                st = visitor_channels.setdefault(vid_raw, {"mobile_attempt": False, "mobile_book": False, "web_book": False})
                if ch_raw == "Mobile":
                    st["mobile_attempt"] = True
                    if y_int == 1:
                        st["mobile_book"] = True
                elif ch_raw == "Internet" and y_int == 1:
                    st["web_book"] = True

        rec = {
            "pax": pax,
            "channel": ch_raw,
            "trip": tr_raw,
            "lead": int(lead) if lead.is_integer() else lead,
            "stay": int(stay) if stay.is_integer() else stay,
            "hour": hour,
            "day": dy_raw,
            "route": get_val("route"),
            "market": get_val("booking_origin"),
            "bag": int(bag_raw),
            "seat": int(seat_raw),
            "meal": int(meal_raw),
            "dur": dur,
            "y": y_int,
            "rev": rev_val,
            "ts": ts_str,
            "vid": vid_str,
        }
        rec["d"] = compute_dim_buckets(rec)
        records.append(rec)

    n_miss_total = sum(missing_by.values())
    checks.append({
        "id": "C2",
        "level": "warning" if bad_outcome else "pass",
        "title": "Outcome recorded for each attempt",
        "detail": (
            f"{fmt_int(bad_outcome)} rows have a booking_complete value other than 0 or 1 and were left out."
            if bad_outcome
            else "booking_complete is 0 or 1 in every row: completed and incomplete attempts are both present."
        ),
    })
    checks.append({
        "id": "C3",
        "level": "warning" if n_miss_total else "pass",
        "title": "Missing values",
        "detail": (
            "Rows with empty fields were left out: " + ", ".join(f"{k} {fmt_int(v)}" for k, v in missing_by.items()) + "."
            if n_miss_total
            else "No empty fields."
        ),
    })
    checks.append({
        "id": "C4",
        "level": "warning" if range_issues else "pass",
        "title": "Values in the expected range",
        "detail": (
            "Rows outside the expected range were left out: " + "; ".join(f"{k}: {fmt_int(v)}" for k, v in range_issues.items()) + "."
            if range_issues
            else "Channel, trip type, day, hour, add-on flags, party size and duration all have valid values."
        ),
    })
    checks.append({
        "id": "C5",
        "level": "warning" if lead_over else "pass",
        "title": "Booking window of 365 days or less",
        "detail": (
            f"{fmt_int(lead_over)} attempts were made more than 365 days before departure. Airlines rarely sell that far ahead, so these rows were left out (same rule as the thesis)."
            if lead_over
            else "All attempts fall within 365 days of departure."
        ),
    })
    checks.append({
        "id": "C6",
        "level": "info" if dups else "pass",
        "title": "Identical rows",
        "detail": (
            f"{fmt_int(dups)} rows are exact copies of another row. They were kept: without an attempt ID, two travelers with the same choices cannot be told apart. Ask the agency to add an attempt ID to the export."
            if dups
            else "No identical rows."
        ),
    })

    if not records:
        checks.append({
            "id": "C9",
            "level": "error",
            "title": "No usable rows",
            "detail": "Every row failed a check, so nothing can be compared.",
        })
        return {
            "blocked": True,
            "checks": checks,
            "total_rows": total_rows,
            "records": [],
            "column_mapping": final_map,
        }

    empties: list[str] = []
    for k in ("lead", "stay", "dur", "hour", "party", "day"):
        cnt: dict[str, int] = {}
        for r in records:
            v = r["d"][k]
            cnt[v] = cnt.get(v, 0) + 1
        for bucket_label in DIMS_META[k]["order"]:
            if not cnt.get(bucket_label):
                empties.append(f"{DIMS_META[k]['label']}: {bucket_label}")

    checks.append({
        "id": "C7",
        "level": "info" if empties else "pass",
        "title": "Gaps in value ranges",
        "detail": (
            f"No attempts at all in {'; '.join(empties)}. Check whether the export was filtered before it was sent."
            if empties
            else "Every range has attempts."
        ),
    })

    small_parts: list[str] = []
    for k in ("route", "market"):
        cnt = {}
        for r in records:
            v = r["d"][k]
            cnt[v] = cnt.get(v, 0) + 1
        vals = list(cnt.values())
        small_n = sum(1 for v in vals if v < min_n)
        label_plural = "routes" if k == "route" else "booking markets"
        small_parts.append(f"{fmt_int(small_n)} of {fmt_int(len(vals))} {label_plural}")

    checks.append({
        "id": "C8",
        "level": "info",
        "title": "Small groups flagged",
        "detail": f"{' and '.join(small_parts)} have fewer than {fmt_int(min_n)} attempts. They are listed but not compared, because their booking rates move too much by chance.",
    })

    bookings = sum(r["y"] for r in records)
    rate = bookings / len(records)
    checks.append({
        "id": "C9",
        "level": "pass",
        "title": "Ready for comparison",
        "detail": f"{fmt_int(len(records))} of {fmt_int(total_rows)} rows used. {fmt_int(bookings)} ended in a booking ({fmt_pct(rate)}).",
    })

    # Detected enriched telemetry
    detected_weeks = weeks
    if len(timestamps) >= 20:
        span_days = (max(timestamps) - min(timestamps)).total_seconds() / 86400.0
        if span_days >= 3.5:
            detected_weeks = round(span_days / 7.0, 2)

    cross_device_stats: Optional[dict[str, Any]] = None
    if visitor_channels:
        mob_visitors = [st for st in visitor_channels.values() if st["mobile_attempt"]]
        mob_unbooked_web_booked = sum(1 for st in mob_visitors if (not st["mobile_book"]) and st["web_book"])
        if mob_visitors:
            cross_device_stats = {
                "tracked_mobile_visitors": len(mob_visitors),
                "switched_to_web_bookings": mob_unbooked_web_booked,
                "cross_device_switch_rate": round(mob_unbooked_web_booked / len(mob_visitors), 4),
            }

    avg_order_value = round(sum(revenue_values) / len(revenue_values), 2) if revenue_values else None

    return {
        "blocked": False,
        "has_warnings": any(c["level"] == "warning" for c in checks),
        "checks": checks,
        "records": records,
        "total_rows": total_rows,
        "usable_rows": len(records),
        "bookings": bookings,
        "rate": rate,
        "min_n": min_n,
        "weeks": weeks,
        "detected_weeks_from_timestamps": detected_weeks if len(timestamps) >= 20 else None,
        "has_timestamp": len(timestamps) > 0,
        "has_user_id": len(visitor_channels) > 0,
        "has_revenue": avg_order_value is not None,
        "avg_order_value": avg_order_value,
        "cross_device_stats": cross_device_stats,
        "column_mapping": final_map,
    }


def norm_filters(filters: dict[str, Any]) -> dict[str, str]:
    out: dict[str, str] = {}
    for k in DIMS_META:
        v = filters.get(k)
        if v is not None and str(v) != "":
            out[k] = str(v)
    return out


def seg_key(filters: dict[str, str]) -> str:
    return "|".join(f"{k}={filters[k]}" for k in DIMS_META if k in filters)


def seg_label(filters: dict[str, str]) -> str:
    parts = [filters[k] if k == "channel" else f"{DIMS_META[k]['label']}: {filters[k]}" for k in DIMS_META if k in filters]
    return " · ".join(parts) if parts else "All attempts"


def parse_seg_key(key: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for part in str(key or "").split("|"):
        if "=" in part:
            k, v = part.split("=", 1)
            if k in DIMS_META:
                out[k] = v
    return out


def segment_stats(
    ds: dict[str, Any],
    filters: dict[str, Any],
    avg_booking_value: float = 420.0,
    gross_margin_pct: float = 12.0,
    include_indices: bool = True,
) -> dict[str, Any]:
    f = norm_filters(filters)
    ks = list(f.keys())
    like_for_like = ("channel" in f) and (len(ks) > 1)
    other_channel = "Internet" if f.get("channel") == "Mobile" else "Mobile"

    n = 0
    b = 0
    cn = 0
    cb = 0
    idx: list[int] = []
    seg_rev_sum = 0.0
    seg_rev_cnt = 0

    records = ds["records"]
    for i, r in enumerate(records):
        rd = r["d"]
        match = True
        for k in ks:
            if rd[k] != f[k]:
                match = False
                break
        if match:
            n += 1
            b += r["y"]
            if include_indices:
                idx.append(i)
            if r.get("rev") and r["y"] == 1:
                seg_rev_sum += r["rev"]
                seg_rev_cnt += 1
            continue

        if like_for_like:
            if rd["channel"] == other_channel:
                m2 = True
                for k in ks:
                    if k != "channel" and rd[k] != f[k]:
                        m2 = False
                        break
                if m2:
                    cn += 1
                    cb += r["y"]
        else:
            cn += 1
            cb += r["y"]

    if like_for_like:
        cf = dict(f)
        cf["channel"] = other_channel
        cmp_label = seg_label(cf)
    elif len(ks) == 1 and "channel" in f:
        cmp_label = other_channel
    else:
        cmp_label = "all other attempts"

    rate = b / n if n > 0 else 0.0
    crate = cb / cn if cn > 0 else 0.0
    z, p_val = two_prop_ztest(b, n, cb, cn) if (n > 0 and cn > 0) else (0.0, 1.0)
    small = (n < ds["min_n"]) or (cn < ds["min_n"])
    if small:
        flag = "small"
    elif p_val < ALPHA_CLEAR:
        flag = "clear"
    elif p_val < 0.05:
        flag = "possible"
    else:
        flag = "none"

    lever = "checkout" if "channel" in f else ("addon" if any(DIMS_META[k]["lever"] == "addon" for k in ks) else "context")
    at_stake = max(0.0, (crate - rate) * n)

    if seg_rev_cnt >= 5:
        effective_aov, aov_source = seg_rev_sum / seg_rev_cnt, "data"
    elif ds.get("avg_order_value"):
        effective_aov, aov_source = ds["avg_order_value"], "data"
    else:
        # The export has no booking value: the workspace's assumed average booking value is used.
        effective_aov, aov_source = avg_booking_value, "assumption"
    weeks = max(0.25, float(ds.get("weeks") or 4.0))
    monthly_factor = 4.33 / weeks
    monthly_bookings_at_stake = at_stake * monthly_factor
    monthly_gbv_at_stake = monthly_bookings_at_stake * effective_aov
    monthly_margin_at_stake = monthly_gbv_at_stake * (gross_margin_pct / 100.0)

    verify_conds = " AND ".join(raw_filter_expr(k, f[k]) for k in ks)
    verify_str = f"Filter {verify_conds} (rows with purchase_lead ≤ 365); count the rows and the rows with booking_complete = 1."

    res = {
        "key": seg_key(f),
        "label": seg_label(f),
        "filters": f,
        "n": n,
        "b": b,
        "rate": rate,
        "ci": wilson_ci(b, n),
        "cmp": {
            "label": cmp_label,
            "n": cn,
            "b": cb,
            "rate": crate,
            "likeForLike": like_for_like,
        },
        "diff": rate - crate,
        "z": z,
        "p": p_val,
        "at_stake": at_stake,
        "effective_aov": round(effective_aov, 2),
        "aov_source": aov_source,
        "monthly_gbv_at_stake": round(monthly_gbv_at_stake, 2),
        "monthly_margin_at_stake": round(monthly_margin_at_stake, 2),
        "flag": flag,
        "lever": lever,
        "lever_label": LEVER_LABEL[lever],
        "weekly_attempts": int(round(n / weeks)),
        "verify": verify_str,
    }
    if include_indices:
        res["idx"] = idx
    return res


def same_country_check(ds: dict[str, Any], seg: dict[str, Any]) -> Optional[dict[str, Any]]:
    f = seg["filters"]
    if "channel" not in f:
        return None
    other = "Internet" if f["channel"] == "Mobile" else "Mobile"
    ks = list(f.keys())

    sm: dict[str, int] = {}
    cm: dict[str, list[int]] = {}
    sn = 0
    for r in ds["records"]:
        rd = r["d"]
        if all(rd[k] == f[k] for k in ks):
            mkt = r["market"]
            sm[mkt] = sm.get(mkt, 0) + 1
            sn += 1
        elif rd["channel"] == other and all(k == "channel" or rd[k] == f[k] for k in ks):
            mkt = r["market"]
            pair = cm.setdefault(mkt, [0, 0])
            pair[0] += 1
            pair[1] += r["y"]

    w = 0
    acc = 0.0
    for mkt, count_seg in sm.items():
        c = cm.get(mkt)
        if c and c[0] >= 20:
            w += count_seg
            acc += count_seg * (c[1] / c[0])
    if w == 0 or sn == 0:
        return None
    return {
        "cmp_rate_same_countries": acc / w,
        "coverage": w / sn,
        "group_rate": seg["rate"],
        "compared_with": seg["cmp"]["label"],
        "gap_widens": (acc / w) > seg["cmp"]["rate"],
    }


def compare_dimension(
    ds: dict[str, Any],
    dim: str,
    limit: int = 0,
    avg_booking_value: float = 420.0,
    gross_margin_pct: float = 12.0,
) -> dict[str, Any]:
    if dim.startswith("mobile×"):
        inner = dim.split("×", 1)[1]
        rows = [
            segment_stats(ds, {"channel": "Mobile", inner: v}, avg_booking_value, gross_margin_pct, include_indices=False)
            for v in DIMS_META[inner]["order"]
        ]
        return {"dimension": dim, "total_distinct": len(rows), "rows": rows}

    meta = DIMS_META[dim]
    cnt: dict[str, int] = {}
    for r in ds["records"]:
        v = r["d"][dim]
        cnt[v] = cnt.get(v, 0) + 1

    total_distinct = len(cnt)
    vals = list(meta["order"]) if meta["order"] else sorted(cnt.keys(), key=lambda x: cnt[x], reverse=True)
    if limit > 0:
        vals = vals[:limit]

    rows = []
    for v in vals:
        if cnt.get(v, 0) > 0:
            rows.append(segment_stats(ds, {dim: v}, avg_booking_value, gross_margin_pct, include_indices=False))
        else:
            rows.append({
                "key": seg_key({dim: v}),
                "label": seg_label({dim: v}),
                "filters": {dim: v},
                "n": 0,
                "b": 0,
                "rate": 0.0,
                "ci": [0.0, 0.0],
                "cmp": {"label": "all other attempts", "n": ds["usable_rows"], "b": ds["bookings"], "rate": ds["rate"], "likeForLike": False},
                "diff": 0.0,
                "z": 0.0,
                "p": 1.0,
                "at_stake": 0.0,
                "effective_aov": avg_booking_value,
                "monthly_gbv_at_stake": 0.0,
                "monthly_margin_at_stake": 0.0,
                "flag": "small",
                "lever": meta["lever"],
                "lever_label": LEVER_LABEL[meta["lever"]],
                "weekly_attempts": 0,
                "verify": "",
            })
    return {"dimension": dim, "total_distinct": total_distinct, "rows": rows}


def candidate_patterns(
    ds: dict[str, Any],
    avg_booking_value: float = 420.0,
    gross_margin_pct: float = 12.0,
    include_indices: bool = False,
) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    min_n = ds["min_n"]
    for k in DIMS_META:
        cnt: dict[str, int] = {}
        for r in ds["records"]:
            v = r["d"][k]
            cnt[v] = cnt.get(v, 0) + 1
        for v, c_n in cnt.items():
            if c_n >= min_n:
                out.append(segment_stats(ds, {k: v}, avg_booking_value, gross_margin_pct, include_indices=include_indices))

    for inner in COMBO_INNER:
        for v in DIMS_META[inner]["order"]:
            out.append(segment_stats(ds, {"channel": "Mobile", inner: v}, avg_booking_value, gross_margin_pct, include_indices=include_indices))

    filtered = [s for s in out if s["flag"] == "clear" and s["rate"] < s["cmp"]["rate"]]
    filtered.sort(key=lambda s: s["at_stake"], reverse=True)
    return filtered


def choose_default_lift(ds: dict[str, Any], seg: dict[str, Any]) -> float:
    for l in LIFTS:
        fe = compute_feasibility(seg["rate"], seg["n"], ds["weeks"], l)
        if fe["weeks"] <= MAX_WEEKS:
            return l
    return 0.30


def change_idea_for_filters(f: dict[str, str], past_experiments: Optional[list[dict[str, Any]]] = None) -> str:
    if f.get("channel") == "Mobile" and f.get("bag") == "Added":
        return "Show the extra-baggage fee on the mobile fare-selection screen, before the add-ons step, so the total does not jump late in checkout."
    if f.get("channel") == "Mobile" and f.get("bag"):
        return "On mobile, show what the fare already includes (cabin bag, checked-bag allowance) beside the price."
    if f.get("channel") == "Mobile" and f.get("seat"):
        return "On mobile, add a one-tap “Assign a seat for me” option and show seat prices before the seat map loads."
    if f.get("channel") == "Mobile" and f.get("meal"):
        return "On mobile, move the meal choice after payment (“Add a meal later in Manage booking”)."
    if f.get("channel") == "Mobile":
        return "Add one-tap mobile payment (Apple Pay / Google Pay) on the mobile payment step."
    if f.get("bag") == "Not added":
        return "Show what the fare already includes (cabin bag, checked-bag allowance) next to the price, so travelers who skip baggage know what they get."
    if f.get("seat") == "Not added":
        return "Make seat selection optional with a clear “Skip, assign at check-in” button."
    if f.get("meal") == "Not added":
        return "Move the meal offer after payment so it does not slow down checkout."
    if f.get("market"):
        return f"Show prices in the local currency and offer the most used local payment method for travelers booking from {f['market']}."
    if f.get("route"):
        return f"Show the full price including taxes and fees on the first results screen for {f['route']}."
    if f.get("dur") or f.get("stay") or f.get("lead"):
        return "Offer a free 24-hour price hold so travelers planning long trips can confirm plans before paying."
    return "Show the full price including taxes and fees on the first results screen."


ICE_RULES = (
    "Impact = 4 + 2.1 × log10(bookings at stake), between 4 and 9.8. "
    "Confidence = 4 + up to 4 points for statistical strength (−log10 p, capped) + 1 for a like-for-like comparison "
    "+ 0.5 for 2,000+ attempts, at most 9.5. "
    "Ease = 9 if the test fits in 6 weeks, 7.5 within 8 weeks, else 5; minus 1 for an add-on group and 2 for a "
    "traveler-context group (harder to change at checkout). Score = average of the three."
)


def compute_ice_score(seg: dict[str, Any], fe: dict[str, Any]) -> dict[str, Any]:
    """ICE priority from the evidence, not from fixed guesses. The rules are in ICE_RULES (shown in the app)."""
    impact = min(9.8, max(4.0, round(4.0 + math.log10(max(1.0, seg.get("at_stake") or 0.0)) * 2.1, 1)))

    p = max(float(seg.get("p") if seg.get("p") is not None else 1.0), 1e-300)
    strength = min(4.0, max(0.0, (-math.log10(p) - 2.0) * 0.5))  # p = 0.01 → 0, p ≤ 1e-10 → 4
    like = 1.0 if (seg.get("cmp") or {}).get("likeForLike") else 0.0
    big = 0.5 if seg.get("n", 0) >= 2000 else 0.0
    confidence = round(min(9.5, 4.0 + strength + like + big), 1)

    ease = 9.0 if fe["weeks"] <= 6 else (7.5 if fe["weeks"] <= 8 else 5.0)
    ease -= {"checkout": 0.0, "addon": 1.0}.get(seg.get("lever", "context"), 2.0)
    ease = round(max(1.0, ease), 1)

    score = round((impact + confidence + ease) / 3.0, 1)
    return {"impact": impact, "confidence": confidence, "ease": ease, "score": score, "rules": ICE_RULES}


def build_rule_brief(ds: dict[str, Any], seg: dict[str, Any]) -> dict[str, Any]:
    lift = choose_default_lift(ds, seg)
    fe = compute_feasibility(seg["rate"], seg["n"], ds["weeks"], lift)
    ice = compute_ice_score(seg, fe)
    target_filter = seg["verify"].replace("Filter ", "").split("; count")[0]
    weeks_int = int(round(ds["weeks"])) if float(ds["weeks"]).is_integer() else ds["weeks"]

    if "channel" in seg["filters"]:
        cd = ds.get("cross_device_stats")
        if cd and ds.get("simulated"):
            cd_risk = (
                f"Cross-device: in this SIMULATED demo data {fmt_pct(cd['cross_device_switch_rate'])} of mobile visitors later booked on desktop. "
                "That share is set by the data generator, so it is not evidence about real travelers."
            )
        elif cd:
            cd_risk = f"Cross-device telemetry shows {fmt_pct(cd['cross_device_switch_rate'])} of mobile searchers later booked on desktop; account for cross-device attribution."
        else:
            cd_risk = "Some travelers search on mobile and pay on a computer; this export cannot link the two, so part of the gap may not be a page problem."
        risks = [
            cd_risk,
            f"Duration assumes the export covers {weeks_int} weeks of traffic; check real weekly traffic before starting.",
            "Run full weeks only (weekday and weekend travelers differ).",
        ]
    else:
        risks = [
            "The gap may partly come from market or route mix (see model check).",
            f"Duration assumes the export covers {weeks_int} weeks of traffic.",
            "Run full weeks only.",
        ]

    return {
        "pattern_key": seg["key"],
        "pattern_label": seg["label"],
        "pattern_statement": f"{seg['label']}: {fmt_pct(seg['rate'])} of {fmt_int(seg['n'])} attempts ended in a booking, compared with {fmt_pct(seg['cmp']['rate'])} for {seg['cmp']['label']}.",
        "why_this_pattern": f"Largest clear gap on a {seg['lever_label'].lower()} this week: about {fmt_int(round(seg['at_stake']))} more bookings if this group matched its comparison group.",
        "hypothesis": f"If the change below removes effort or a late surprise from checkout for {seg['label']}, then more of these attempts will end in a booking, closing part of the {abs(100.0 * seg['diff']):.1f}-point gap to {seg['cmp']['label']}.",
        "change_to_test": change_idea_for_filters(seg["filters"]),
        "control": "Usual checkout, no change.",
        "target_filter": target_filter,
        "primary_metric": "Booking completion rate: completed bookings ÷ booking attempts in the target group, per randomly assigned visitor (50/50, fixed for the whole test).",
        "guardrail_metrics": ["Average booking value", "Add-on revenue per booking", "Payment errors"],
        "relative_lift": lift,
        "feasibility": fe,
        "lift_table": [compute_feasibility(seg["rate"], seg["n"], ds["weeks"], l) for l in LIFTS],
        "ice": ice,
        "decision_rule": "Adopt the change only if the variant’s completion rate is higher with p < 0.05 once the planned sample is reached, and no guardrail falls by more than 2%. Do not stop early.",
        "risks": risks,
        "manager_question": "Do you approve showing this change to half of the target group for the planned number of weeks?",
        "source": "rules",
    }


def detect_experiment_conflicts(pattern_key: str, active_experiments: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Checks whether any Planned or Running experiment overlaps in traffic segment with the candidate pattern."""
    cand_f = parse_seg_key(pattern_key)
    conflicts = []
    for exp in active_experiments:
        if exp.get("status") not in ("Planned", "Running", "Pending Approval"):
            continue
        exp_f = parse_seg_key(exp.get("pattern_key", ""))
        # Overlap occurs if for every shared dimension key, values are identical (e.g., Mobile overlaps with Mobile|bag=Added)
        shared_keys = set(cand_f.keys()) & set(exp_f.keys())
        if not cand_f or not exp_f:
            overlap = True
        elif all(cand_f[k] == exp_f[k] for k in shared_keys):
            # If they share at least one filter (like channel=Mobile) or have disjoint dimension keys (orthogonal slice), warn!
            overlap = True
        else:
            overlap = False

        if overlap:
            exact = cand_f == exp_f
            conflicts.append({
                "exp_code": exp.get("exp_code"),
                "status": exp.get("status"),
                "pattern_label": exp.get("pattern_label"),
                "change_to_test": exp.get("change_to_test"),
                "severity": "high" if exact else "medium",
                "reason": (
                    f"Exact target segment collision with {exp.get('exp_code')} ({exp.get('status')})."
                    if exact
                    else f"Overlapping traffic slice with {exp.get('exp_code')} ({exp.get('pattern_label')}). Use mutually exclusive bucketing layers."
                ),
            })
    return conflicts
