from datetime import datetime, timezone
from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import relationship

from .database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(255), unique=True, index=True, nullable=False)
    full_name = Column(String(255), nullable=False)
    title = Column(String(255), default="Growth Manager")
    password_hash = Column(String(255), nullable=False)
    is_demo = Column(Boolean, default=False)
    created_at = Column(DateTime, default=utcnow)

    memberships = relationship("WorkspaceMember", back_populates="user", cascade="all, delete-orphan")


class Workspace(Base):
    __tablename__ = "workspaces"

    id = Column(Integer, primary_key=True, index=True)
    slug = Column(String(120), unique=True, index=True, nullable=False)
    name = Column(String(255), nullable=False)
    currency = Column(String(16), default="USD")
    avg_booking_value = Column(Float, default=420.0)
    gross_margin_pct = Column(Float, default=12.0)
    min_group_size = Column(Integer, default=300)
    default_weeks = Column(Float, default=4.0)

    llm_provider = Column(String(64), nullable=True)
    llm_api_key = Column(String(512), nullable=True)
    llm_model = Column(String(128), nullable=True)
    llm_base_url = Column(String(512), nullable=True)

    active_dataset_id = Column(Integer, nullable=True)
    active_model_id = Column(Integer, nullable=True)
    # Pilot assumptions (Lean Canvas: hours saved per report, staff cost per hour)
    hours_per_report = Column(Float, default=3.0)
    staff_cost_per_hour = Column(Float, default=25.0)
    # Follow-up economics (cost, win-back rate and incentive per action; call capacity; hold-out share)
    action_settings_json = Column(Text, nullable=True)
    created_at = Column(DateTime, default=utcnow)

    members = relationship("WorkspaceMember", back_populates="workspace", cascade="all, delete-orphan")
    datasets = relationship("DatasetSnapshot", back_populates="workspace", cascade="all, delete-orphan")
    models = relationship("TrainedModel", back_populates="workspace", cascade="all, delete-orphan")
    experiments = relationship("Experiment", back_populates="workspace", cascade="all, delete-orphan")
    audit_logs = relationship("AuditLog", back_populates="workspace", cascade="all, delete-orphan")


class WorkspaceMember(Base):
    __tablename__ = "workspace_members"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), index=True, nullable=False)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    role = Column(String(32), default="analyst")  # analyst | approver | admin
    created_at = Column(DateTime, default=utcnow)

    workspace = relationship("Workspace", back_populates="members")
    user = relationship("User", back_populates="memberships")


class DatasetSnapshot(Base):
    __tablename__ = "dataset_snapshots"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), index=True, nullable=False)
    name = Column(String(255), nullable=False)
    period_label = Column(String(128), default="Current 4-Week Export")
    file_path = Column(String(512), nullable=False)
    column_mapping_json = Column(Text, default="{}")
    weeks_covered = Column(Float, default=4.0)
    min_n = Column(Integer, default=300)

    total_rows = Column(Integer, default=0)
    usable_rows = Column(Integer, default=0)
    bookings = Column(Integer, default=0)
    booking_rate = Column(Float, default=0.0)
    blocked = Column(Boolean, default=False)
    has_warnings = Column(Boolean, default=False)

    has_timestamp = Column(Boolean, default=False)
    has_user_id = Column(Boolean, default=False)
    has_revenue = Column(Boolean, default=False)
    avg_order_value = Column(Float, nullable=True)

    checks_json = Column(Text, default="[]")
    summary_cache_json = Column(Text, default="{}")
    uploaded_by_name = Column(String(255), default="System")
    is_sample = Column(Boolean, default=False)
    created_at = Column(DateTime, default=utcnow)

    workspace = relationship("Workspace", back_populates="datasets")


class TrainedModel(Base):
    __tablename__ = "trained_models"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), index=True, nullable=False)
    dataset_id = Column(Integer, nullable=True)
    name = Column(String(255), nullable=False)
    version_tag = Column(String(64), default="v1.0")
    model_path = Column(String(512), nullable=False)

    roc_auc = Column(Float, default=0.0)
    top20_booking_rate = Column(Float, default=0.0)
    test_base_rate = Column(Float, default=0.0)
    test_rows = Column(Integer, default=0)
    n_estimators = Column(Integer, default=40)
    max_depth = Column(Integer, default=8)

    decile_rates_json = Column(Text, default="[]")
    params_json = Column(Text, default="{}")
    is_prebuilt = Column(Boolean, default=False)
    created_by_name = Column(String(255), default="System")
    created_at = Column(DateTime, default=utcnow)

    workspace = relationship("Workspace", back_populates="models")


class Experiment(Base):
    __tablename__ = "experiments"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), index=True, nullable=False)
    dataset_id = Column(Integer, nullable=True)
    exp_code = Column(String(32), index=True, nullable=False)
    pattern_key = Column(String(255), nullable=False)
    pattern_label = Column(String(255), nullable=False)
    pattern_statement = Column(Text, default="")
    why_this_pattern = Column(Text, default="")
    hypothesis = Column(Text, default="")
    change_to_test = Column(Text, nullable=False)
    control_desc = Column(Text, default="Usual checkout, no change.")
    target_filter = Column(Text, default="")
    primary_metric = Column(Text, default="")
    guardrail_metrics_json = Column(Text, default="[]")
    decision_rule = Column(Text, default="")
    risks_json = Column(Text, default="[]")
    manager_question = Column(Text, default="")
    source = Column(String(32), default="rules")  # rules | ai | manual
    agent_run_id = Column(Integer, nullable=True)  # the agent draft this experiment came from, if any

    baseline_rate = Column(Float, default=0.0)
    relative_lift = Column(Float, default=0.2)
    target_rate = Column(Float, default=0.0)
    per_group_sample = Column(Integer, default=0)
    planned_weeks = Column(Integer, default=0)
    weekly_attempts = Column(Integer, default=0)

    ice_impact = Column(Float, default=8.0)
    ice_confidence = Column(Float, default=7.5)
    ice_ease = Column(Float, default=8.0)
    ice_score = Column(Float, default=7.8)
    est_monthly_revenue_at_stake = Column(Float, default=0.0)

    # Status: Pending Approval | Planned | Running | Finished | Rolled Out | Stopped | Rejected
    status = Column(String(32), default="Planned")
    created_by_name = Column(String(255), default="Growth Manager")
    approved_by_name = Column(String(255), nullable=True)
    approval_note = Column(Text, nullable=True)
    approved_at = Column(DateTime, nullable=True)
    is_demo = Column(Boolean, default=False)

    control_attempts = Column(Integer, nullable=True)
    control_bookings = Column(Integer, nullable=True)
    variant_attempts = Column(Integer, nullable=True)
    variant_bookings = Column(Integer, nullable=True)
    result_json = Column(Text, nullable=True)

    created_at = Column(DateTime, default=utcnow)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow)

    workspace = relationship("Workspace", back_populates="experiments")


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), index=True, nullable=False)
    actor_name = Column(String(255), nullable=False)
    actor_role = Column(String(64), default="analyst")
    action = Column(String(64), nullable=False)
    entity_type = Column(String(64), default="system")
    entity_ref = Column(String(128), default="")
    detail = Column(Text, default="")
    created_at = Column(DateTime, default=utcnow)

    workspace = relationship("Workspace", back_populates="audit_logs")


class AgentRun(Base):
    """One weekly-agent draft. Lets the app measure how often drafts are approved and how the tests end."""

    __tablename__ = "agent_runs"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), index=True, nullable=False)
    dataset_id = Column(Integer, nullable=True)
    user_name = Column(String(255), default="")
    mode = Column(String(32), default="rule_based")  # live_llm | rule_based
    provider = Column(String(64), default="builtin")
    model = Column(String(128), default="none")
    pattern_key = Column(String(255), default="")
    pattern_label = Column(String(255), default="")
    change_to_test = Column(Text, default="")
    relative_lift = Column(Float, default=0.0)
    tools_used_json = Column(Text, default="[]")
    brief_json = Column(Text, default="{}")  # the drafted brief, so the weekly report can reuse it
    llm_error = Column(Text, nullable=True)
    created_at = Column(DateTime, default=utcnow, index=True)


class WeeklyReport(Base):
    """A saved one-page weekly report (pattern + experiment brief + data and model facts)."""

    __tablename__ = "weekly_reports"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), index=True, nullable=False)
    dataset_id = Column(Integer, nullable=True)
    week_label = Column(String(32), default="")  # ISO week, e.g. 2026-W50
    title = Column(String(255), default="")
    source = Column(String(32), default="rules")  # rules | ai
    created_by_name = Column(String(255), default="System")
    report_json = Column(Text, default="{}")
    created_at = Column(DateTime, default=utcnow, index=True)


class Campaign(Base):
    """A win-back campaign: the follow-up plan for abandoned attempts, with a random hold-out group,
    and the measured result (contacted vs hold-out) once it is recorded."""

    __tablename__ = "campaigns"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), index=True, nullable=False)
    code = Column(String(32), nullable=False)  # CMP-001
    name = Column(String(255), default="")
    dataset_id = Column(Integer, nullable=True)
    model_id = Column(Integer, nullable=True)
    status = Column(String(32), default="Pending approval")  # Pending approval | Running | Finished | Rejected
    holdout_pct = Column(Float, default=0.10)
    economics_json = Column(Text, default="{}")  # assumptions used for the plan
    values_json = Column(Text, default="{}")  # booking value and margin used
    summary_json = Column(Text, default="{}")  # expected numbers per action, contacts and hold-out sizes
    rows_json = Column(Text, default="[]")  # [attempt idx, action index, chance, hold-out 0/1]
    results_json = Column(Text, nullable=True)  # recorded outcome per action
    note = Column(Text, default="")
    created_by_name = Column(String(255), default="")
    approved_by_name = Column(String(255), nullable=True)
    is_demo = Column(Boolean, default=False)
    agent_run_id = Column(Integer, nullable=True)
    created_at = Column(DateTime, default=utcnow, index=True)
    finished_at = Column(DateTime, nullable=True)
