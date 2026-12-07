from typing import Any, Optional
from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    email: str
    password: str


class RegisterRequest(BaseModel):
    email: str
    password: str = Field(min_length=6)
    full_name: str
    title: str = "Growth Manager"
    workspace_name: str = "My Travel Agency OTA"


class DemoSwitchRequest(BaseModel):
    role: str = "analyst"  # analyst | approver | admin


class WorkspaceUpdateRequest(BaseModel):
    name: Optional[str] = None
    currency: Optional[str] = None
    avg_booking_value: Optional[float] = None
    gross_margin_pct: Optional[float] = None
    min_group_size: Optional[int] = None
    default_weeks: Optional[float] = None
    llm_provider: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_model: Optional[str] = None
    llm_base_url: Optional[str] = None
    hours_per_report: Optional[float] = None
    staff_cost_per_hour: Optional[float] = None


class WorkspaceCreateRequest(BaseModel):
    name: str
    currency: str = "USD"
    avg_booking_value: float = 420.0
    gross_margin_pct: float = 12.0


class DatasetSettingsUpdate(BaseModel):
    min_n: int = Field(ge=20, le=10000, default=300)
    weeks_covered: float = Field(ge=0.5, le=104, default=4.0)
    period_label: Optional[str] = None


class TrainModelRequest(BaseModel):
    dataset_id: Optional[int] = None
    name: Optional[str] = None
    n_estimators: int = Field(ge=10, le=200, default=40)
    max_depth: int = Field(ge=3, le=16, default=8)
    min_samples_leaf: int = Field(ge=5, le=200, default=25)


class CreateExperimentRequest(BaseModel):
    dataset_id: Optional[int] = None
    pattern_key: str
    pattern_label: str = ""  # ignored: the server labels the pattern from pattern_key
    pattern_statement: str = ""
    why_this_pattern: str = ""
    hypothesis: str = ""
    change_to_test: str
    control_desc: str = "Usual checkout, no change."
    target_filter: str = ""
    primary_metric: str = ""
    guardrail_metrics: list[str] = []
    decision_rule: str = ""
    risks: list[str] = []
    manager_question: str = ""
    agent_run_id: Optional[int] = None
    source: str = "rules"
    relative_lift: float = 0.20
    # Ignored: ICE is scored on the server from the evidence (analytics_engine.compute_ice_score).
    ice_impact: Optional[float] = None
    ice_confidence: Optional[float] = None
    ice_ease: Optional[float] = None
    approve_immediately: bool = False
    approver_name: Optional[str] = None
    approval_note: Optional[str] = None


class ApproveExperimentRequest(BaseModel):
    decision: str = "approve"  # approve | reject
    approver_name: Optional[str] = None
    note: Optional[str] = None


class StatusUpdateRequest(BaseModel):
    status: str  # Pending Approval | Planned | Running | Finished | Rolled Out | Stopped | Rejected


class RecordResultRequest(BaseModel):
    control_attempts: int = Field(ge=0)
    control_bookings: int = Field(ge=0)
    variant_attempts: int = Field(ge=0)
    variant_bookings: int = Field(ge=0)


class AgentDraftRequest(BaseModel):
    dataset_id: Optional[int] = None
    focus_pattern_key: Optional[str] = None
    language: str = "en"


class AgentChatRequest(BaseModel):
    question: str
    history: list[dict[str, Any]] = []
    dataset_id: Optional[int] = None
    language: str = "en"


class TestLlmRequest(BaseModel):
    provider: Optional[str] = None
    api_key: Optional[str] = None
    model: Optional[str] = None
    base_url: Optional[str] = None
