import csv
import io
import json
import random
import shutil
import time
from datetime import datetime, timedelta
from typing import Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from sqlalchemy.orm import Session

from ..auth import WorkspaceContext, get_workspace_context, log_audit
from ..config import BUNDLED_DATA_DIR, DATASETS_DIR, settings
from ..database import get_db
from ..models import DatasetSnapshot
from ..schemas import DatasetSettingsUpdate
from ..services.analytics_engine import parse_and_validate_dataset, segment_stats
from ..services.runtime_cache import get_parsed_dataset, invalidate_dataset_cache, is_simulated_snapshot
from ..services.schema_mapper import inspect_csv_preview

router = APIRouter(prefix="/api/datasets", tags=["datasets"])


def serialize_snapshot(s: DatasetSnapshot, active_id: Optional[int]) -> dict:
    try:
        checks = json.loads(s.checks_json or "[]")
    except Exception:
        checks = []
    try:
        mapping = json.loads(s.column_mapping_json or "{}")
    except Exception:
        mapping = {}
    return {
        "id": s.id,
        "name": s.name,
        "period_label": s.period_label,
        "weeks_covered": s.weeks_covered,
        "min_n": s.min_n,
        "total_rows": s.total_rows,
        "usable_rows": s.usable_rows,
        "bookings": s.bookings,
        "booking_rate": s.booking_rate,
        "blocked": s.blocked,
        "has_warnings": s.has_warnings,
        "has_timestamp": s.has_timestamp,
        "has_user_id": s.has_user_id,
        "has_revenue": s.has_revenue,
        "avg_order_value": s.avg_order_value,
        "checks": checks,
        "column_mapping": {k: v for k, v in mapping.items() if not k.startswith("_")},
        "uploaded_by_name": s.uploaded_by_name,
        "is_sample": s.is_sample,
        "simulated": is_simulated_snapshot(s),
        "is_active": s.id == active_id,
        "created_at": s.created_at.isoformat() if s.created_at else None,
    }


@router.get("")
def list_datasets(
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    snaps = (
        db.query(DatasetSnapshot)
        .filter(DatasetSnapshot.workspace_id == ctx.workspace.id)
        .order_by(DatasetSnapshot.id.desc())
        .all()
    )
    return [serialize_snapshot(s, ctx.workspace.active_dataset_id) for s in snaps]


async def _read_limited(file: UploadFile) -> bytes:
    limit = settings.MAX_UPLOAD_MB * 1024 * 1024
    raw = await file.read(limit + 1)
    if len(raw) > limit:
        raise HTTPException(status_code=413, detail=f"File is larger than {settings.MAX_UPLOAD_MB} MB.")
    return raw


@router.post("/preview")
async def preview_csv(
    file: UploadFile = File(...),
    _ctx: WorkspaceContext = Depends(get_workspace_context),
):
    raw_bytes = await _read_limited(file)
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    return inspect_csv_preview(raw_bytes)


@router.post("/upload")
async def upload_dataset(
    file: UploadFile = File(...),
    period_label: str = Form("Weekly Funnel Export"),
    weeks_covered: float = Form(4.0),
    min_n: int = Form(300),
    column_mapping_json: str = Form("{}"),
    normalize_values: bool = Form(True),
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    raw_bytes = await _read_limited(file)
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    try:
        custom_map = json.loads(column_mapping_json) if column_mapping_json else {}
    except Exception:
        custom_map = {}

    parsed = parse_and_validate_dataset(
        raw_bytes,
        min_n=max(20, min_n),
        weeks=max(0.5, weeks_covered),
        custom_mapping=custom_map if custom_map else None,
        use_value_normalizer=normalize_values,
    )

    effective_weeks = parsed.get("detected_weeks_from_timestamps") or weeks_covered
    ts_tag = int(time.time() * 1000)
    safe_name = (file.filename or "booking_export.csv").replace("/", "_").replace("\\", "_")
    dst_path = DATASETS_DIR / f"ws_{ctx.workspace.id}_{ts_tag}_{safe_name}"
    dst_path.write_bytes(raw_bytes)

    stored_map = dict(parsed.get("column_mapping") or {})
    stored_map["_normalize_values"] = normalize_values

    snap = DatasetSnapshot(
        workspace_id=ctx.workspace.id,
        name=safe_name,
        period_label=period_label.strip() or safe_name,
        file_path=str(dst_path),
        column_mapping_json=json.dumps(stored_map),
        weeks_covered=effective_weeks,
        min_n=max(20, min_n),
        total_rows=parsed["total_rows"],
        usable_rows=parsed.get("usable_rows", 0),
        bookings=parsed.get("bookings", 0),
        booking_rate=parsed.get("rate", 0.0),
        blocked=parsed["blocked"],
        has_warnings=parsed.get("has_warnings", False),
        has_timestamp=parsed.get("has_timestamp", False),
        has_user_id=parsed.get("has_user_id", False),
        has_revenue=parsed.get("has_revenue", False),
        avg_order_value=parsed.get("avg_order_value"),
        checks_json=json.dumps(parsed["checks"]),
        uploaded_by_name=ctx.user.full_name,
        is_sample=False,
    )
    db.add(snap)
    db.flush()
    ctx.workspace.active_dataset_id = snap.id

    log_audit(
        db,
        workspace_id=ctx.workspace.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.role,
        action="DATASET_UPLOADED",
        entity_type="dataset",
        entity_ref=f"DS-{snap.id}",
        detail=f"Uploaded '{safe_name}' ({snap.usable_rows:,}/{snap.total_rows:,} usable rows, blocked={snap.blocked}).",
    )
    db.commit()
    db.refresh(snap)
    return serialize_snapshot(snap, ctx.workspace.active_dataset_id)


def _generate_enriched_ota_csv_bytes() -> bytes:
    """SIMULATED data: 6,000 random rows with timestamps, visitor_id and order value.

    Every rate in this file (desktop vs mobile, the mobile-to-desktop switch share, order values)
    is set by the code below, so results from it only show that the features work. They are
    not findings about real travelers.
    """
    rng = random.Random(202612)
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "attempt_timestamp", "visitor_id", "passengers", "device", "journey_type",
        "days_to_departure", "stay_days", "dep_hour", "dep_day", "od_pair",
        "pos_country", "extra_baggage", "seat_selection", "inflight_meal",
        "duration_hours", "order_value", "converted"
    ])
    routes = ["SINNRT", "HKGLHR", "SYDSIN", "LAXICN", "DXBLHR", "KULSYD", "TPENRT", "BKKHND"]
    countries = ["Singapore", "United Kingdom", "Australia", "United States", "Japan", "Malaysia", "South Korea"]
    days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    start_dt = datetime(2026, 11, 1, 8, 0, 0)

    # Create 400 cross-device visitors who browse on mobile first, then 35% of them book on desktop!
    vid_counter = 10000
    for i in range(6000):
        dt = start_dt + timedelta(minutes=rng.randint(0, 28 * 24 * 60))
        is_cross_pair = i < 800
        if is_cross_pair and i % 2 == 0:
            vid = f"VIS-{vid_counter + (i // 2)}"
            device = "mobile_web"
            force_y = 0
        elif is_cross_pair and i % 2 == 1:
            vid = f"VIS-{vid_counter + (i // 2)}"
            device = "desktop"
            force_y = 1 if rng.random() < 0.36 else 0
        else:
            vid = f"VIS-{20000 + i}"
            device = "mobile_web" if rng.random() < 0.34 else "desktop"
            force_y = None

        pax = rng.choices([1, 2, 3, 4], weights=[55, 30, 10, 5])[0]
        jtype = rng.choices(["RoundTrip", "OneWay"], weights=[82, 18])[0]
        lead = rng.randint(2, 180)
        stay = rng.choice([2, 4, 5, 7, 10, 14, 21])
        hour = rng.randint(0, 23)
        day = days[dt.weekday()]
        route = rng.choice(routes)
        country = rng.choice(countries)
        bag = 1 if rng.random() < 0.58 else 0
        seat = 1 if rng.random() < 0.35 else 0
        meal = 1 if rng.random() < 0.42 else 0
        dur = round(rng.uniform(3.5, 13.5), 1)
        base_prob = 0.185 if device == "desktop" else 0.112
        if bag:
            base_prob += 0.025 if device == "desktop" else -0.012
        if country == "Australia":
            base_prob *= 0.65
        y = force_y if force_y is not None else (1 if rng.random() < max(0.02, min(0.65, base_prob)) else 0)
        val = round((260 + dur * 42 + bag * 55 + seat * 28) * pax * rng.uniform(0.9, 1.15), 2)
        writer.writerow([
            dt.strftime("%Y-%m-%d %H:%M:%S"), vid, pax, device, jtype,
            lead, stay, hour, day, route, country, bag, seat, meal, dur, val, y
        ])
    return buf.getvalue().encode("utf-8")


@router.post("/load-sample")
def load_sample_dataset(
    preset: str = Query("ba_50k", description="ba_50k | ota_enriched"),
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    if preset == "ota_enriched":
        raw_bytes = _generate_enriched_ota_csv_bytes()
        dst_path = DATASETS_DIR / f"ws_{ctx.workspace.id}_ota_enriched_{int(time.time())}.csv"
        dst_path.write_bytes(raw_bytes)
        parsed = parse_and_validate_dataset(raw_bytes, min_n=150, weeks=4.0, use_value_normalizer=True)
        stored_map = dict(parsed.get("column_mapping") or {})
        stored_map["_normalize_values"] = True
        stored_map["_simulated"] = True
        snap = DatasetSnapshot(
            workspace_id=ctx.workspace.id,
            name="SIMULATED_ota_demo_6k.csv",
            period_label="Simulated demo data (generated by code, not real bookings)",
            file_path=str(dst_path),
            column_mapping_json=json.dumps(stored_map),
            weeks_covered=parsed.get("detected_weeks_from_timestamps") or 4.0,
            min_n=150,
            total_rows=parsed["total_rows"],
            usable_rows=parsed["usable_rows"],
            bookings=parsed["bookings"],
            booking_rate=parsed["rate"],
            blocked=parsed["blocked"],
            has_warnings=parsed.get("has_warnings", False),
            has_timestamp=parsed.get("has_timestamp", False),
            has_user_id=parsed.get("has_user_id", False),
            has_revenue=parsed.get("has_revenue", False),
            avg_order_value=parsed.get("avg_order_value"),
            checks_json=json.dumps(parsed["checks"]),
            uploaded_by_name=ctx.user.full_name,
            is_sample=True,
        )
    else:
        existing_ba = (
            db.query(DatasetSnapshot)
            .filter(
                DatasetSnapshot.workspace_id == ctx.workspace.id,
                DatasetSnapshot.name == "customer_booking.csv",
                DatasetSnapshot.is_sample == True,
            )
            .first()
        )
        if existing_ba:
            existing_ba.min_n = 300
            existing_ba.weeks_covered = 4.0
            invalidate_dataset_cache(existing_ba.id)
            ctx.workspace.active_dataset_id = existing_ba.id
            db.commit()
            return serialize_snapshot(existing_ba, ctx.workspace.active_dataset_id)

        src = BUNDLED_DATA_DIR / "customer_booking.csv"
        if not src.exists():
            raise HTTPException(status_code=404, detail="Bundled customer_booking.csv not found.")
        dst_path = DATASETS_DIR / f"ws_{ctx.workspace.id}_sample_customer_booking.csv"
        shutil.copyfile(src, dst_path)
        raw_bytes = dst_path.read_bytes()
        parsed = parse_and_validate_dataset(raw_bytes, min_n=300, weeks=4.0)
        snap = DatasetSnapshot(
            workspace_id=ctx.workspace.id,
            name="customer_booking.csv",
            period_label="Sample BA Export (4 Weeks · 50k Attempts)",
            file_path=str(dst_path),
            column_mapping_json=json.dumps(parsed.get("column_mapping") or {}),
            weeks_covered=4.0,
            min_n=300,
            total_rows=parsed["total_rows"],
            usable_rows=parsed["usable_rows"],
            bookings=parsed["bookings"],
            booking_rate=parsed["rate"],
            blocked=parsed["blocked"],
            has_warnings=parsed.get("has_warnings", False),
            checks_json=json.dumps(parsed["checks"]),
            uploaded_by_name=ctx.user.full_name,
            is_sample=True,
        )

    db.add(snap)
    db.flush()
    ctx.workspace.active_dataset_id = snap.id
    log_audit(
        db,
        workspace_id=ctx.workspace.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.role,
        action="SAMPLE_DATASET_LOADED",
        entity_type="dataset",
        entity_ref=f"DS-{snap.id}",
        detail=f"Loaded sample preset '{preset}' ({snap.name}).",
    )
    db.commit()
    db.refresh(snap)
    return serialize_snapshot(snap, ctx.workspace.active_dataset_id)


@router.post("/{dataset_id}/activate")
def activate_dataset(
    dataset_id: int,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    snap = (
        db.query(DatasetSnapshot)
        .filter(DatasetSnapshot.id == dataset_id, DatasetSnapshot.workspace_id == ctx.workspace.id)
        .first()
    )
    if not snap:
        raise HTTPException(status_code=404, detail="Dataset snapshot not found.")
    ctx.workspace.active_dataset_id = snap.id
    db.commit()
    return serialize_snapshot(snap, ctx.workspace.active_dataset_id)


@router.patch("/{dataset_id}/settings")
def update_dataset_settings(
    dataset_id: int,
    req: DatasetSettingsUpdate,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    snap = (
        db.query(DatasetSnapshot)
        .filter(DatasetSnapshot.id == dataset_id, DatasetSnapshot.workspace_id == ctx.workspace.id)
        .first()
    )
    if not snap:
        raise HTTPException(status_code=404, detail="Dataset snapshot not found.")

    snap.min_n = req.min_n
    snap.weeks_covered = req.weeks_covered
    if req.period_label is not None and req.period_label.strip():
        snap.period_label = req.period_label.strip()

    invalidate_dataset_cache(snap.id)
    parsed = get_parsed_dataset(snap)
    snap.checks_json = json.dumps(parsed.get("checks", []))
    snap.has_warnings = parsed.get("has_warnings", False)

    log_audit(
        db,
        workspace_id=ctx.workspace.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.role,
        action="ANALYSIS_RERUN",
        entity_type="dataset",
        entity_ref=f"DS-{snap.id}",
        detail=f"Re-ran analysis with min_n={snap.min_n}, weeks={snap.weeks_covered}.",
    )
    db.commit()
    db.refresh(snap)
    return serialize_snapshot(snap, ctx.workspace.active_dataset_id)


@router.get("/compare")
def compare_snapshots(
    base_id: int,
    target_id: int,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
):
    s_base = db.query(DatasetSnapshot).filter(DatasetSnapshot.id == base_id, DatasetSnapshot.workspace_id == ctx.workspace.id).first()
    s_targ = db.query(DatasetSnapshot).filter(DatasetSnapshot.id == target_id, DatasetSnapshot.workspace_id == ctx.workspace.id).first()
    if not s_base or not s_targ:
        raise HTTPException(status_code=404, detail="Both snapshots must belong to this workspace.")

    ds_base = get_parsed_dataset(s_base)
    ds_targ = get_parsed_dataset(s_targ)
    if ds_base.get("blocked") or ds_targ.get("blocked"):
        raise HTTPException(status_code=400, detail="Cannot compare blocked dataset snapshots.")

    slices = [
        ("Overall", {}),
        ("Mobile", {"channel": "Mobile"}),
        ("Internet (Web)", {"channel": "Internet"}),
        ("Mobile · Extra baggage: Added", {"channel": "Mobile", "bag": "Added"}),
        ("RoundTrip", {"trip": "RoundTrip"}),
    ]
    deltas = []
    for label, filt in slices:
        if not filt:
            r1, n1 = ds_base["rate"], ds_base["usable_rows"]
            r2, n2 = ds_targ["rate"], ds_targ["usable_rows"]
        else:
            st1 = segment_stats(ds_base, filt, include_indices=False)
            st2 = segment_stats(ds_targ, filt, include_indices=False)
            r1, n1 = st1["rate"], st1["n"]
            r2, n2 = st2["rate"], st2["n"]
        deltas.append({
            "segment": label,
            "base_attempts": n1,
            "base_rate": round(r1, 4),
            "target_attempts": n2,
            "target_rate": round(r2, 4),
            "delta_pts": round(100.0 * (r2 - r1), 2),
        })

    return {
        "base": {"id": s_base.id, "name": s_base.name, "period_label": s_base.period_label},
        "target": {"id": s_targ.id, "name": s_targ.name, "period_label": s_targ.period_label},
        "deltas": deltas,
    }
