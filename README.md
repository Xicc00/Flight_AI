# FlightPulse AI — Flight Booking Conversion Assistant (v2.0 Production)

An enterprise-grade **OTA Flight Checkout Conversion Intelligence & A/B Experimentation Platform** (comparable to **Optimizely Opal**, **VWO Copilot**, **Eppo**, and **Amplitude Experiment**, purpose-built for Online Travel Agencies).

一个面向在线旅行社（OTA）的**可部署生产级 AI 结账转化诊断与 A/B 实验全生命周期平台**。它彻底重构了早期静态演示原型，提供多租户工作空间、角色权限审批（RBAC）、异构 CSV 智能字段映射、在线 `scikit-learn` 随机森林重训与类 SHAP 归因、多模型统一 AI Agent 网关以及完整的容器化云端部署能力。

---

## 1. Why This Is a Deployable SaaS Product (vs. the Initial Prototype)

| Capability / 能力维度 | Initial Prototype (早期演示版) | FlightPulse AI v2.0 (完整生产版) |
| :--- | :--- | :--- |
| **Backend & Persistence / 后端与存储** | None (`localStorage` in browser only) | **FastAPI + SQLAlchemy ORM** (`SQLite` out-of-the-box, seamless `PostgreSQL` via `DATABASE_URL`) |
| **AI Agent Runtime / AI 运行时** | Locked to private `window.claude.use('sample')` | **Unified Multi-LLM Gateway** (`Gemini`, `OpenAI`, `Anthropic Claude`, `DeepSeek`, `OpenAI-Compatible`) + **Zero-Key Statistical Tool-Calling Fallback** |
| **Auth & Governance / 权限与审计** | No login, single anonymous view | **JWT Auth + Multi-Tenant Workspaces + RBAC** (`Analyst` / `Approver` / `Admin`) + Immutable **Audit Log** + 1-Click Demo Role Switcher |
| **Data Ingestion / 数据接入** | Hardcoded 14 exact BA column names | **Smart CSV Schema Mapper** (auto-maps GA4/BigQuery/Amadeus aliases) + Optional **`attempt_timestamp`**, **`visitor_id` (Cross-Device Attribution)**, & **`booking_value` (Revenue at Stake)** + Multi-Snapshot Delta Comparison |
| **ML Model Studio / 模型工作台** | Static offline `forest.json` only | **Online `scikit-learn` Retraining** per agency dataset (Formula 4-4 smoothed target encoding), Model Version Registry, Hold-out ROC-AUC & Decile Lift, Vectorized TreeSHAP |
| **Experiment Engine / 实验平台** | Basic table row | **Traffic Overlap Conflict Detection**, **ICE Priority Scoring**, **SRM (Sample Ratio Mismatch) Chi-Square Guard**, **Power Curve**, **Markdown / Feature-Flag JSON / Deterministic JS Bucketing SDK Export**, Print/PDF |
| **Localization / 多语言** | English static text | **1-Click English / 简体中文 Switch** + Light/Dark Theme |
| **Deployment / 部署架构** | Manual file serving | **Single-Container Multi-Stage `Dockerfile`**, `docker-compose.yml` (+ Postgres profile), `render.yaml`, `railway.json`, `/api/health` |

---

## 2. Anti-Hallucination 4-Layer Architecture（四层防幻觉混合架构）

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ 1. DETERMINISTIC STATISTICAL ENGINE (Python)                                │
│    C1–C9 Data Gate · Wilson 95% CI · Two-Prop Z-Test · Direct Country       │
│    Standardization · Cross-Device Linkage · Power/MDE · Chi-Square SRM      │
├─────────────────────────────────────────────────────────────────────────────┤
│ 2. PREDICTIVE & EXPLAINABLE ML STUDIO (scikit-learn + Vectorized TreeSHAP)  │
│    Per-Agency Online Random Forest Retraining · Smoothed Target Encoding    │
│    (Thesis Formula 4-4) · Hold-Out ROC-AUC & Deciles · Segment Attribution  │
├─────────────────────────────────────────────────────────────────────────────┤
│ 3. UNIFIED MULTI-LLM TOOL-CALLING AGENT GATEWAY                             │
│    8 Read-Only Tools (list_patterns, segment_stats, compare_dimension,      │
│    model_drivers, sample_size, past_tests, check_conflicts, list_values)    │
│    → Code ALWAYS recomputes sample size, duration & revenue post-generation │
├─────────────────────────────────────────────────────────────────────────────┤
│ 4. HUMAN-IN-THE-LOOP RBAC GOVERNANCE & EXPERIMENT LIFECYCLE                 │
│    Analyst Drafts → E-Commerce Lead Approves → Traffic Conflict & SRM Check │
│    → Institutional Experiment Memory (`past_tests` moat)                    │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Quick Start（快速启动指南）

### Option A — Docker Compose (Recommended for Production / VPS)

```bash
cp .env.example .env
# Optional: set GEMINI_API_KEY / OPENAI_API_KEY / ANTHROPIC_API_KEY / DEEPSEEK_API_KEY in .env
# (Or configure API keys anytime inside the web UI under "6 · Workspace & AI"!)

docker compose up --build -d
```

Open **`http://localhost:8000`**.
- Health check: `http://localhost:8000/api/health`
- Interactive OpenAPI / Swagger docs: `http://localhost:8000/docs`
- Optional PostgreSQL 16 mode: `docker compose --profile postgres up --build -d` (with `DATABASE_URL=postgresql+psycopg2://flightpulse:flightpulse_secret@postgres:5432/flightpulse`).

### Option B — Local One-Command Run (Windows / macOS / Linux)

**Windows PowerShell:**
```powershell
# Production single-port mode (serves built React SPA + FastAPI on http://localhost:8000):
.\start.ps1

# Hot-reload development mode (Backend :8000 + Vite :5173):
.\start.ps1 -Dev
```

**Linux / macOS:**
```bash
chmod +x start.sh
./start.sh
```

### Option C — 1-Click Cloud PaaS Deployment (Render / Railway / Fly.io / Cloud Run)

Because the root `Dockerfile` compiles the React SPA and bundles it directly into the FastAPI image:
- **Render**: Connect repository → Render automatically detects [`render.yaml`](./render.yaml) with persistent disk `/app/backend/storage` and `/api/health`.
- **Railway**: Connect repository → Railway automatically detects [`railway.json`](./railway.json) and deploys the single container.

---

## 4. Demo Accounts & RBAC Roles（内置演示账号与角色）

On first startup, the database automatically seeds the **SkyPath Airlines & OTA** workspace with the 50,000-row British Airways dataset, the pre-trained Random Forest (`AUC 0.7889`), and historical experiment `EXP-001`.

You can click any of the **1-Click Demo Role Cards** on the login page (or use the sidebar **Demo Role Switcher** anytime), or sign in with password `demo1234`:

| Role | Email | Capabilities |
| :--- | :--- | :--- |
| **Analyst** (`Growth PM`) | `growth@skypath-ota.com` | Upload/map CSVs, explore segments, run AI planning agent, submit briefs to approval queue |
| **Approver** (`E-Commerce Lead`) | `lead@skypath-ota.com` | All Analyst capabilities + **Approve / Reject** queued experiments, manage rollout status, log verified results |
| **Admin** (`Platform Admin`) | `admin@skypath-ota.com` | All capabilities + Retrain ML models, configure Multi-LLM API keys, manage workspace economics & audit trail |

---

## 5. Running Automated Tests（运行自动化验收测试）

The `pytest` suite verifies **all 12 original Build Spec acceptance tests (§13 T1–T12)** plus **Smart CSV Mapping**, **Cross-Device Journey Telemetry**, **RBAC Governance**, **SRM Detection**, and **Online Model Retraining**:

```bash
cd backend
pytest -v
```

---

## 6. Repository Structure（目录结构）

```text
├── backend/
│   ├── app/
│   │   ├── main.py                  # FastAPI entrypoint, SPA static host & healthcheck
│   │   ├── models.py                # SQLAlchemy ORM (Users, Workspaces, Snapshots, Models, Experiments, AuditLogs)
│   │   ├── auth.py                  # JWT + bcrypt + RBAC workspace context
│   │   ├── services/
│   │   │   ├── schema_mapper.py     # Smart CSV alias auto-detection & enum normalization
│   │   │   ├── analytics_engine.py  # C1–C9 checks, Wilson CI, Z-test, Same-Country check, SRM, ICE, GBV
│   │   │   ├── ml_engine.py         # Online scikit-learn RF trainer + vectorized TreeSHAP attribution
│   │   │   ├── llm_gateway.py       # Multi-LLM tool-calling loop + deterministic statistical agent
│   │   │   └── seed.py              # Initial workspace, BA 50k dataset, RF model & EXP-001 seeder
│   │   └── routers/                 # REST API routers (/api/auth, workspaces, datasets, analytics, models, experiments, agent)
│   ├── data/                        # Bundled customer_booking.csv & baseline forest.json
│   └── tests/                       # Comprehensive pytest acceptance & SaaS regression suite
├── frontend/                        # React 19 + TypeScript + Tailwind v4 + Vite SPA (EN / 中文)
├── docs/                            # Original Lean Canvas, Build Spec & Bilingual Presentation Guide
├── Dockerfile                       # Multi-stage Node + Python single-container build
├── docker-compose.yml               # Production container orchestration + optional Postgres
├── render.yaml / railway.json       # Cloud PaaS deployment blueprints
└── start.ps1 / start.sh             # One-click local startup scripts
```
