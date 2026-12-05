import csv
import io
from typing import Any, Optional

CANONICAL_REQUIRED = [
    "num_passengers",
    "sales_channel",
    "trip_type",
    "purchase_lead",
    "length_of_stay",
    "flight_hour",
    "flight_day",
    "route",
    "booking_origin",
    "wants_extra_baggage",
    "wants_preferred_seat",
    "wants_in_flight_meals",
    "flight_duration",
    "booking_complete",
]

CANONICAL_OPTIONAL = [
    "attempt_timestamp",
    "visitor_id",
    "booking_value",
]

COLUMN_ALIASES: dict[str, list[str]] = {
    "num_passengers": ["num_passengers", "passengers", "pax", "party_size", "travelers", "num_travelers", "adults"],
    "sales_channel": ["sales_channel", "channel", "device", "platform", "device_category", "booking_channel"],
    "trip_type": ["trip_type", "journey_type", "itinerary_type", "flight_type", "way_type"],
    "purchase_lead": ["purchase_lead", "lead_time", "lead_days", "days_before_departure", "advance_purchase", "days_to_departure"],
    "length_of_stay": ["length_of_stay", "stay_days", "stay_length", "trip_duration_days", "nights"],
    "flight_hour": ["flight_hour", "dep_hour", "departure_hour", "hour_of_day"],
    "flight_day": ["flight_day", "dep_day", "departure_day", "day_of_week", "weekday"],
    "route": ["route", "od", "od_pair", "sector", "origin_destination", "flight_route"],
    "booking_origin": ["booking_origin", "market", "booking_market", "country", "pos_country", "origin_country", "user_country"],
    "wants_extra_baggage": ["wants_extra_baggage", "extra_baggage", "baggage", "checked_bag", "has_baggage", "ancillary_bag"],
    "wants_preferred_seat": ["wants_preferred_seat", "preferred_seat", "seat_selection", "seat", "has_seat", "ancillary_seat"],
    "wants_in_flight_meals": ["wants_in_flight_meals", "in_flight_meals", "meal", "meals", "inflight_meal", "has_meal"],
    "flight_duration": ["flight_duration", "duration", "duration_hours", "flight_hours", "block_hours"],
    "booking_complete": ["booking_complete", "converted", "is_booked", "completed", "booking_status", "outcome", "purchased"],
    "attempt_timestamp": ["attempt_timestamp", "timestamp", "created_at", "event_time", "booking_date", "attempt_date", "date"],
    "visitor_id": ["visitor_id", "user_id", "client_id", "customer_id", "traveler_id", "anonymous_id", "cookie_id"],
    "booking_value": ["booking_value", "order_value", "revenue", "total_price", "fare_total", "gbv", "amount_usd", "price"],
}


def decode_csv_bytes(raw_bytes: bytes) -> str:
    for enc in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            return raw_bytes.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw_bytes.decode("latin-1", errors="replace")


def auto_detect_mapping(headers: list[str]) -> dict[str, Optional[str]]:
    norm_to_orig: dict[str, str] = {}
    for h in headers:
        cleaned = h.strip().lstrip("\ufeff")
        norm = cleaned.lower().replace(" ", "_").replace("-", "_")
        if norm and norm not in norm_to_orig:
            norm_to_orig[norm] = cleaned

    mapping: dict[str, Optional[str]] = {}
    used: set[str] = set()
    for target in CANONICAL_REQUIRED + CANONICAL_OPTIONAL:
        matched: Optional[str] = None
        for alias in COLUMN_ALIASES.get(target, [target]):
            a_norm = alias.lower().replace(" ", "_").replace("-", "_")
            if a_norm in norm_to_orig and norm_to_orig[a_norm] not in used:
                matched = norm_to_orig[a_norm]
                used.add(matched)
                break
        mapping[target] = matched
    return mapping


def inspect_csv_preview(raw_bytes: bytes, max_preview_rows: int = 5) -> dict[str, Any]:
    text = decode_csv_bytes(raw_bytes)
    reader = csv.reader(io.StringIO(text))
    rows = []
    total_count = 0
    headers: list[str] = []
    for idx, row in enumerate(reader):
        if idx == 0:
            headers = [c.strip().lstrip("\ufeff") for c in row]
            continue
        if not row or (len(row) == 1 and row[0].strip() == ""):
            continue
        total_count += 1
        if len(rows) < max_preview_rows:
            rows.append(dict(zip(headers, row)))

    suggested_mapping = auto_detect_mapping(headers)
    missing_required = [col for col in CANONICAL_REQUIRED if not suggested_mapping.get(col)]
    return {
        "headers": headers,
        "total_rows": total_count,
        "preview_rows": rows,
        "suggested_mapping": suggested_mapping,
        "missing_required": missing_required,
        "ready_without_manual_mapping": len(missing_required) == 0,
    }


def normalize_channel_value(val: str) -> str:
    v = val.strip()
    low = v.lower()
    if low in ("internet", "web", "desktop", "pc", "desktop_web", "online"):
        return "Internet"
    if low in ("mobile", "phone", "app", "ios", "android", "mobile_web", "mweb", "smartphone"):
        return "Mobile"
    return v


def normalize_trip_value(val: str) -> str:
    v = val.strip()
    low = v.lower().replace("_", "").replace("-", "").replace(" ", "")
    if low in ("roundtrip", "return", "rt", "twoway"):
        return "RoundTrip"
    if low in ("oneway", "ow", "single"):
        return "OneWay"
    if low in ("circletrip", "multicity", "openjaw", "circle"):
        return "CircleTrip"
    return v


DAY_MAP = {
    "mon": "Mon", "monday": "Mon", "1": "Mon",
    "tue": "Tue", "tues": "Tue", "tuesday": "Tue", "2": "Tue",
    "wed": "Wed", "wednesday": "Wed", "3": "Wed",
    "thu": "Thu", "thur": "Thu", "thurs": "Thu", "thursday": "Thu", "4": "Thu",
    "fri": "Fri", "friday": "Fri", "5": "Fri",
    "sat": "Sat", "saturday": "Sat", "6": "Sat",
    "sun": "Sun", "sunday": "Sun", "7": "Sun", "0": "Sun",
}


def normalize_day_value(val: str) -> str:
    v = val.strip()
    if v in ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"):
        return v
    return DAY_MAP.get(v.lower(), v)


def normalize_binary_value(val: str) -> str:
    v = val.strip()
    if v in ("0", "1"):
        return v
    low = v.lower()
    if low in ("true", "yes", "y", "booked", "completed", "added", "1.0"):
        return "1"
    if low in ("false", "no", "n", "abandoned", "incomplete", "not added", "0.0"):
        return "0"
    return v
