import json
import shutil
from datetime import datetime, timezone
from sqlalchemy.orm import Session

from ..auth import hash_password, log_audit
from ..config import BUNDLED_DATA_DIR, DATASETS_DIR, MODELS_DIR
from ..models import DatasetSnapshot, Experiment, TrainedModel, User, Workspace, WorkspaceMember
from .analytics_engine import evaluate_experiment_result, parse_and_validate_dataset
from .ml_engine import load_forest_json


def seed_initial_data(db: Session) -> None:
    """Seeds demo OTA workspace, RBAC demo users, BA 50k dataset, pre-trained Random Forest, and EXP-001."""
    existing_ws = db.query(Workspace).first()
    if existing_ws:
        return

    # 1. Demo Users representing the 3 real-world OTA roles
    analyst = User(
        email="growth@skypath-ota.com",
        full_name="Alex Chen",
        title="Growth & CRO Product Manager",
        password_hash=hash_password("demo1234"),
        is_demo=True,
    )
    approver = User(
        email="lead@skypath-ota.com",
        full_name="Sarah Jenkins",
        title="Head of E-Commerce & Checkout",
        password_hash=hash_password("demo1234"),
        is_demo=True,
    )
    admin = User(
        email="admin@skypath-ota.com",
        full_name="Yuanhao Jiang",
        title="Platform Admin & Data Lead",
        password_hash=hash_password("demo1234"),
        is_demo=True,
    )
    db.add_all([analyst, approver, admin])
    db.flush()

    # 2. Default OTA Workspace
    ws = Workspace(
        slug="skypath-ota",
        name="SkyPath Airlines & OTA",
        currency="USD",
        avg_booking_value=420.0,
        gross_margin_pct=12.0,
        min_group_size=300,
        default_weeks=4.0,
    )
    db.add(ws)
    db.flush()

    db.add_all([
        WorkspaceMember(workspace_id=ws.id, user_id=analyst.id, role="analyst"),
        WorkspaceMember(workspace_id=ws.id, user_id=approver.id, role="approver"),
        WorkspaceMember(workspace_id=ws.id, user_id=admin.id, role="admin"),
    ])

    # 3. Copy & register sample customer_booking.csv (50,000 attempts)
    sample_csv_src = BUNDLED_DATA_DIR / "customer_booking.csv"
    if sample_csv_src.exists():
        dst_csv = DATASETS_DIR / f"ws_{ws.id}_sample_customer_booking.csv"
        shutil.copyfile(sample_csv_src, dst_csv)
        raw_bytes = dst_csv.read_bytes()
        parsed = parse_and_validate_dataset(raw_bytes, min_n=300, weeks=4.0)

        snap = DatasetSnapshot(
            workspace_id=ws.id,
            name="customer_booking.csv",
            period_label="Sample BA Export (4 Weeks · 50k Attempts)",
            file_path=str(dst_csv),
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
            uploaded_by_name="System Seed",
            is_sample=True,
        )
        db.add(snap)
        db.flush()
        ws.active_dataset_id = snap.id

    # 4. Copy & register pre-trained Random Forest (forest.json)
    sample_model_src = BUNDLED_DATA_DIR / "forest.json"
    if sample_model_src.exists():
        dst_model = MODELS_DIR / f"ws_{ws.id}_prebuilt_forest.json"
        shutil.copyfile(sample_model_src, dst_model)
        f_json = load_forest_json(dst_model) or {}
        metrics = f_json.get("metrics") or {}
        params = f_json.get("params") or {}

        tm = TrainedModel(
            workspace_id=ws.id,
            dataset_id=ws.active_dataset_id,
            name="Web Random Forest (Smoothed Target Encoding · Formula 4-4)",
            version_tag="v1.0-ba50k",
            model_path=str(dst_model),
            roc_auc=float(metrics.get("auc", 0.7889)),
            top20_booking_rate=float(metrics.get("top20_booking_rate", 0.38)),
            test_base_rate=float(metrics.get("test_base_rate", 0.1497)),
            test_rows=int(metrics.get("test_rows", 9833)),
            n_estimators=int(params.get("n_estimators", 40)),
            max_depth=int(params.get("max_depth", 8)),
            decile_rates_json=json.dumps(metrics.get("decile_rates", [])),
            params_json=json.dumps(params),
            is_prebuilt=True,
            created_by_name="System Seed",
        )
        db.add(tm)
        db.flush()
        ws.active_model_id = tm.id

    # 5. Seed EXP-001 example entry (matches Build Spec §9 & §13 T10) and the example win-back campaign
    db.add(create_seed_exp001(ws.id, ws.active_dataset_id))
    db.add(create_example_campaign(ws.id, ws.active_dataset_id, ws.active_model_id))

    log_audit(
        db,
        workspace_id=ws.id,
        actor_name="System",
        actor_role="system",
        action="WORKSPACE_INITIALIZED",
        entity_type="workspace",
        entity_ref=ws.slug,
        detail="Seeded sample 50,000-row British Airways dataset, Random Forest model (AUC 0.7889), and historical experiment EXP-001.",
    )
    db.commit()


def create_seed_exp001(workspace_id: int, dataset_id: int | None = None) -> Experiment:
    res = evaluate_experiment_result(3600, 390, 3580, 401)
    return Experiment(
        workspace_id=workspace_id,
        dataset_id=dataset_id,
        exp_code="EXP-001",
        pattern_key="channel=Mobile",
        pattern_label="Mobile",
        pattern_statement="Mobile: 10.8% of 5,525 attempts ended in a booking, compared with 15.5% for Internet.",
        why_this_pattern="Historical baseline mobile checkout form simplification test.",
        hypothesis="If we condense passenger details onto a single screen on mobile, fewer travelers will abandon before payment.",
        change_to_test="One-page passenger-details form on mobile (all fields on one screen)",
        control_desc="Multi-step passenger details form.",
        target_filter="sales_channel = Mobile",
        primary_metric="Booking completion rate (50/50 split)",
        guardrail_metrics_json=json.dumps(["Average booking value", "Add-on revenue per booking", "Form validation errors"]),
        decision_rule="Adopt if variant completion rate is higher with p < 0.05 once 3,521 attempts/group are reached.",
        risks_json=json.dumps(["Cross-device browsing on mobile and booking on desktop."]),
        manager_question="Do you approve showing this change to half of mobile travelers for 6 weeks?",
        source="rules",
        baseline_rate=0.1079,
        relative_lift=0.20,
        target_rate=0.1295,
        per_group_sample=3521,
        planned_weeks=6,
        weekly_attempts=1381,
        ice_impact=8.2,
        ice_confidence=7.0,
        ice_ease=7.5,
        ice_score=7.6,
        est_monthly_revenue_at_stake=118550.0,
        status="Finished",
        created_by_name="Alex Chen (Growth PM)",
        approved_by_name="E-commerce lead (example)",
        approval_note="Initial mobile checkout hypothesis — concluded with no statistically significant lift.",
        approved_at=datetime(2026, 10, 26, 9, 0, tzinfo=timezone.utc),
        is_demo=True,
        control_attempts=3600,
        control_bookings=390,
        variant_attempts=3580,
        variant_bookings=401,
        result_json=json.dumps(res),
    )


EXAMPLE_CAMPAIGN_SUMMARY = {
    "by_action": {
        "agent_call": {"contacts": 252, "holdout": 28, "avg_chance": 0.55, "expected_bookings": 27.7},
        "price_lock": {"contacts": 750, "holdout": 84, "avg_chance": 0.39, "expected_bookings": 29.3},
        "reminder": {"contacts": 6300, "holdout": 700, "avg_chance": 0.115, "expected_bookings": 36.2},
    },
    "contacts": 7302,
    "holdout": 812,
    "expected_bookings": 93.2,
}

EXAMPLE_CAMPAIGN_RESULTS = {
    "agent_call": {"contacted": 252, "contacted_booked": 35, "holdout": 28, "holdout_booked": 1},
    "price_lock": {"contacted": 750, "contacted_booked": 41, "holdout": 84, "holdout_booked": 2},
    "reminder": {"contacted": 6300, "contacted_booked": 150, "holdout": 700, "holdout_booked": 7},
}


def create_example_campaign(workspace_id: int, dataset_id: int | None = None, model_id: int | None = None):
    """CMP-001: an example win-back campaign with SIMULATED results, so the measurement page can be shown."""
    import json

    from ..models import Campaign
    from .actions import DEFAULT_ECONOMICS

    return Campaign(
        workspace_id=workspace_id,
        code="CMP-001",
        name="Example: one week of win-back follow-ups (simulated results)",
        dataset_id=dataset_id,
        model_id=model_id,
        status="Finished",
        holdout_pct=0.10,
        economics_json=json.dumps(DEFAULT_ECONOMICS),
        values_json=json.dumps({"booking_value": 420.0, "margin_pct": 12.0, "margin_value": 50.4, "source": "assumption"}),
        summary_json=json.dumps(EXAMPLE_CAMPAIGN_SUMMARY),
        rows_json="[]",
        results_json=json.dumps(EXAMPLE_CAMPAIGN_RESULTS),
        note="Example entry: the results are simulated to show how a campaign is measured against its hold-out group. Not evidence.",
        created_by_name="System (example)",
        approved_by_name="Sarah Jenkins (Head of E-Commerce)",
        is_demo=True,
    )


def ensure_example_campaign(db: Session) -> None:
    """Databases created before campaigns existed get the example too (only if the demo has no campaigns)."""
    from ..models import Campaign

    ws = db.query(Workspace).filter(Workspace.slug == "skypath-ota").first()
    if not ws or db.query(Campaign).filter(Campaign.workspace_id == ws.id).first():
        return
    db.add(create_example_campaign(ws.id, ws.active_dataset_id, ws.active_model_id))
    db.commit()
