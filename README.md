# FlightPulse AI — Flight Booking Conversion Assistant

A course prototype (MVP) of an AI agent for online travel agencies (OTAs). It answers one question each week: **"Which checkout change should we test next?"** It reads a booking export, finds one booking pattern that the data supports, and drafts one A/B experiment that a manager must approve.

课程原型（MVP）：给在线旅行社用的 AI agent。每周读取订票数据，找出一个有数据支持的问题，起草一个 A/B 实验，由经理审批后才执行。

Built from the Lean Canvas in [`docs/Flight_Booking_Lean_Canvas.md`](./docs/Flight_Booking_Lean_Canvas.md) and the build spec in [`docs/Flight_Booking_Agent_Build_Spec.md`](./docs/Flight_Booking_Agent_Build_Spec.md).

| | |
| --- | --- |
| Author（作者） | JIANG YUANHAO — course "Building Your Own AI Business Model" |
| Live demo（在线演示） | <https://flight-ai.top> — one-click demo roles; the demo is restored every night and uploads are deleted after 2 hours |
| Status（状态） | Course prototype. Analysis, model and experiment maths are tested; it has not yet run a pilot with a real travel agency |
| Data（数据） | Public British Airways customer booking sample, 50,000 attempts (no prices, dates or customer IDs) |

### Why this problem（为什么做这个）

- Flight checkouts lose most visitors: SaleCycle's data from 90+ travel brands put airline booking abandonment at about 88% and online travel overall at about 81% ([PhocusWire](https://www.phocuswire.com/Tracking-280-million-online-travel-bookings)). Across all of e-commerce the average is about 70% ([Baymard Institute, 50 studies](https://baymard.com/lists/cart-abandonment-rate)).
- Mobile converts worse: on travel and hospitality sites in 2023, desktop visitors converted at 7.6% and mobile visitors at 2.6% (Contentsquare via [Statista](https://www.statista.com/statistics/1350599/conversion-rate-travel-tourism-websites-by-device-worldwide/)). The BA sample shows the same direction: mobile 10.8% vs web 15.5%.
- Checkout design is fixable: Baymard estimates that a large site can gain about 35% in conversion from checkout usability fixes alone ([Baymard](https://baymard.com/blog/cart-abandonment-rate)). The hard part for a small team is choosing *which* change to test and proving it worked — that is the job of this assistant.

（机票结账流失率很高，手机端转化更低，而结账设计是可以改进的。难点是选出值得测试的改动并证明它有效，这正是本工具要做的。）

---

## 1. What it does（功能）

| Step | What happens | Who does it |
| --- | --- | --- |
| 1. Data check | Required columns, outcomes, value ranges, duplicates, small groups (checks C1–C9) | Code |
| 2. Group comparison | Booking rate per group, Wilson 95% range, two-proportion z-test, same-country check | Code |
| 3. Model check | Random forest scores each attempt; tree path attribution (a fast approximation of SHAP) explains the scores | Code (scikit-learn) |
| 4. Experiment draft | An LLM agent calls read-only tools (`list_patterns`, `segment_stats`, `compare_dimension`, `model_drivers`, `sample_size`, `past_tests`, `check_conflicts`, `list_values`) and writes the brief. Code then recomputes sample size, duration and revenue estimates. | LLM + code |
| 5. Approval | Only a signed-in E-Commerce Lead (approver) or Admin can approve. Approved tests go to the experiment log, which the agent reads next week. | Human |

Other features: CSV column mapping for exports with different column names, optional `attempt_timestamp` / `visitor_id` / `booking_value` columns, model retraining per workspace, SRM (sample ratio mismatch) check on results, English / 简体中文 interface.

### Pilot metrics, model health and weekly reports（试点指标、模型健康、周报）

The **Pilot Metrics & Model Health** page (nav item 6) measures the Lean Canvas key metrics from the workspace's own records, so a pilot can show whether the assistant is worth paying for:

| Metric | How it is measured |
| --- | --- |
| Approval rate | Approved ÷ (approved + rejected) experiments; example entries such as EXP-001 are excluded |
| Test win rate | Finished tests whose variant beat control at p < 0.05 (two-proportion z-test on the recorded result) |
| Draft adoption | Agent drafts that were logged as experiments (each draft is stored as an *agent run* and linked to its experiment) |
| AI vs rules | Approval and win rates for LLM drafts and rule-based drafts side by side |
| Learning loop | Rejection notes are listed and given to the agent before its next draft |
| Time saved | Weeks with a saved report × hours per report (Admin sets hours and staff cost), compared with the USD 99/month price |
| Model health | ROC-AUC and top-fifth booking rate of the active model on the current export vs. its hold-out test; flagged when the export *is* the training data |
| Data drift | Population Stability Index (PSI) per dimension between the training export and the current one (< 0.1 stable, 0.1–0.25 moderate, ≥ 0.25 major) → verdict *healthy / watch / retrain* |

**Weekly one-page report:** "One-page report" on the brief page opens a printable HTML page (pattern, comparison, same-country check, experiment, data checks, model, other gaps). Reports can be saved; the server also saves one per workspace every Monday at 08:00 (rule-based, no AI credits).

**ICE priority** is computed on the server from the evidence (impact from bookings at stake; confidence from the p-value, like-for-like comparison and sample size; ease from the weeks needed and the kind of change). Values sent by the browser are ignored.


---

## 2. Read this before a demo（演示前必读）

**The AI agent needs an LLM API key.** Without one, step 4 and the chat use built-in rules instead, and the UI labels them "Rule-based draft · no AI (LLM) used". Add a key on the **Workspace & AI** settings page (Admin) or in `.env` (`GEMINI_API_KEY=...`). If a key is set but the call fails, the trace shows the error and the draft is labelled rule-based.
（没有配置 API key 时，第 4 步和问答由规则生成，页面会明确标注"未使用 AI"。演示前请先配置 Gemini key。）

**Simulated dataset.** The upload dialog offers "Simulated demo data (6,000 rows)". It is generated by code in `backend/app/routers/dataset_router.py`; its rates (desktop vs mobile, mobile-to-desktop switching, order values) are set by the generator. Use it only to show how column mapping, cross-device stats and revenue maths work, never as evidence.
（"模拟演示数据"是代码生成的，其中的比例是写死的，只能用来演示功能，不能当作发现。）

**Revenue figures are estimates.** The British Airways sample has no prices, so the headline card shows *bookings* at stake per month, and the money value only as an estimate based on the workspace's assumed average booking value (default USD 420, editable in Settings), assuming the gap closes fully.
（英航数据没有价格：首页卡片显示每月可多出的预订数，金额只作为估算，默认每单 420 美元，并假设差距完全消除。）

**A gap is a correlation.** The experiment exists to test whether the change causes more bookings.

---

## 3. Quick start（启动）

### Docker Compose

```bash
cp .env.example .env
# Optional: GEMINI_API_KEY=... (or add a key later in Settings as Admin)
docker compose up --build -d
```

Open `http://localhost:8000` · health check `/api/health` · API docs `/docs`.
Optional PostgreSQL: `docker compose --profile postgres up --build -d` with `DATABASE_URL=postgresql+psycopg2://flightpulse:flightpulse_secret@postgres:5432/flightpulse`.

### Local

```powershell
.\start.ps1        # Windows: builds the SPA, serves everything on :8000
.\start.ps1 -Dev   # Backend :8000 + Vite :5173 with hot reload
```

```bash
chmod +x start.sh && ./start.sh   # Linux / macOS
```

### Cloud (Render / Railway)

The root `Dockerfile` builds the React app and the FastAPI server into one image. Render reads [`render.yaml`](./render.yaml) (persistent disk at `/app/backend/storage`); Railway reads [`railway.json`](./railway.json). See the security notes below before making a deployment public.

---

## 4. Demo accounts and roles（演示账号与角色）

On first start the app creates the **SkyPath Airlines & OTA** workspace with the 50,000-row British Airways sample, the pre-trained random forest and the example experiment `EXP-001` (an example entry, not a real result).

Click a role card on the login page, or sign in with password `demo1234`:

| Role | Email | Can do |
| --- | --- | --- |
| Analyst (Growth PM) | `growth@skypath-ota.com` | Upload/map CSVs, explore groups, run the agent, **submit** briefs for approval |
| Approver (E-Commerce Lead) | `lead@skypath-ota.com` | Analyst rights + approve/reject briefs, change experiment status, record results |
| Admin (Platform Admin) | `admin@skypath-ota.com` | All of the above + workspace settings and AI keys, train/upload/activate models, reset the experiment log |

The server enforces these roles; the UI hides the actions a role cannot take.

---

## 5. Security notes for a public deployment（公开部署的安全设置）

| Setting | Why |
| --- | --- |
| `DEMO_LOGIN_ENABLED=false` | The role cards log in without a password, so on a public server anyone could act as the demo Admin. Leave it `true` only for a classroom demo. |
| `JWT_SECRET_KEY` (32+ random characters) | Signs login tokens. If it is unset or a placeholder, the server creates a random one and keeps it in `storage/.jwt_secret`. |
| Server LLM keys (`GEMINI_API_KEY`, …) | Only ever sent to the provider's official endpoint. A custom base URL needs its own key; in production it must be `https://` and cannot be a local or private address. |
| Workspace LLM keys | Stored encrypted (Fernet, key derived from the JWT secret) and shown masked. If the base URL changes, the saved key is cleared. |
| `MAX_UPLOAD_MB` (default 50) | Largest CSV or `forest.json` accepted. Uploaded models are checked so a malformed tree cannot hang the server. |
| `AI_USER_HOURLY_LIMIT` (20), `AI_DAILY_LIMIT` (300) | Live LLM calls per user per hour and per server per day, so a public demo cannot run up the API bill. At the limit the agent gives the rule-based draft and says why. `0` = no limit. |
| `LOGIN_MAX_FAILS_ACCOUNT` (8), `LOGIN_MAX_FAILS_IP` (30), `LOGIN_WINDOW_MIN` (15) | Sign-in is blocked for a while after repeated failures (HTTP 429 with `Retry-After`). |
| `REGISTER_MAX_PER_IP_HOUR` (10) | New accounts per address per hour. |
| `TRUST_PROXY_HEADERS` (true) | Behind Caddy / nginx the visitor address is the last `X-Forwarded-For` entry (the one the proxy added). Set `false` if the app faces the internet directly. |
| Public demo clean-up | While `DEMO_LOGIN_ENABLED=true`, visitor uploads are deleted after `DEMO_UPLOAD_TTL_HOURS` (2) and the demo workspace is restored every night during `DEMO_RESET_HOUR` (04:00). An Admin can also restore it from the Pilot Metrics page. |

---

## 6. Operations（运维）

**Scheduled jobs** run inside the app (no cron needed); a file lock makes sure only one process runs them. Times are business time, `JOBS_UTC_OFFSET_HOURS` (default 9 = Korea / Japan).

| Job | When | What |
| --- | --- | --- |
| `backup` | daily, `BACKUP_HOUR` (03:00) | Consistent copy of the SQLite database to `storage/backups/`, keeping the newest `BACKUP_KEEP` (7) |
| `weekly_report` | `WEEKLY_REPORT_WEEKDAY` (0 = Monday) at `WEEKLY_REPORT_HOUR` (08:00) | Saves this week's one-page report for every workspace that has data |
| `demo_uploads` | hourly | Public demo only: removes visitor uploads older than the TTL |
| `demo_reset` | daily, during `DEMO_RESET_HOUR` (04:00) | Public demo only: restores the demo workspace (sample data, model, EXP-001, default settings) |

Set `JOBS_ENABLED=false` to turn them all off. Platform admins (`PLATFORM_ADMIN_EMAILS`, default the demo Admin) see job status and can make a backup from the Pilot Metrics page.

**Backups and restore** (SQLite):

```bash
docker compose exec flightpulse python -m app.services.backup list
docker compose exec flightpulse python -m app.services.backup create
# restore (the app must be stopped; the current database is backed up first as "pre-restore")
docker compose stop flightpulse
docker compose run --rm flightpulse python -m app.services.backup restore flightpulse-YYYYMMDD-HHMMSSmmm-daily.db
docker compose up -d
```

For PostgreSQL use the database provider's backups.

**Schema migrations:** `create_all` only creates missing tables, so column changes are versioned in `backend/app/services/migrations.py`. They run once at start-up, are recorded in `schema_migrations`, and the SQLite file is backed up before the first pending one. An older database is upgraded automatically on the next deploy.

---

## 7. Tests（测试）

```bash
cd backend
pytest -v
```

The suite checks the build-spec acceptance tests (§13 T1–T12) on the bundled data, plus column mapping, role enforcement, key handling, simulated-data labels, SRM detection and model retraining. `test_ops_api.py` covers agent-run tracking, server-side ICE, pilot metrics, model health, weekly reports, sign-in and registration limits, the AI usage limit, backups, migrations and the demo reset; `test_units.py` covers the limit, PSI, metrics, report-escaping, backup and schedule helpers.

GitHub Actions (`.github/workflows/tests.yml`) runs the backend tests and the frontend type check and build on every push and pull request.

---

## 8. Repository structure（目录）

```text
├── backend/
│   ├── app/
│   │   ├── main.py                  # FastAPI entry point, serves the built SPA, /api/health
│   │   ├── models.py                # SQLAlchemy: users, workspaces, datasets, models, experiments, agent runs, weekly reports, audit log
│   │   ├── auth.py                  # JWT, bcrypt, roles, encrypted secrets
│   │   ├── services/
│   │   │   ├── schema_mapper.py     # CSV column aliases and value normalisation
│   │   │   ├── analytics_engine.py  # C1–C9 checks, Wilson CI, z-test, same-country check, SRM
│   │   │   ├── ml_engine.py         # scikit-learn random forest training, scoring, path attribution
│   │   │   ├── llm_gateway.py       # LLM tool-calling loop (Gemini, OpenAI, Anthropic, DeepSeek) + rule-based fallback
│   │   │   ├── pilot_metrics.py     # Lean Canvas key metrics, PSI drift, ranking quality, model-health verdict
│   │   │   ├── report.py            # Printable weekly one-page report
│   │   │   ├── guards.py            # AI usage, sign-in and registration limits
│   │   │   ├── jobs.py              # In-app scheduler: backups, weekly reports, demo clean-up
│   │   │   ├── backup.py · migrations.py · demo.py
│   │   │   └── seed.py              # Demo workspace, BA sample, model, EXP-001
│   │   └── routers/                 # REST API
│   ├── data/                        # customer_booking.csv (BA sample) and forest.json
│   └── tests/
├── frontend/                        # React + TypeScript + Tailwind + Vite (EN / 中文)
├── docs/                            # Lean Canvas, build spec, demo script
├── .github/workflows/tests.yml       # CI: backend tests + frontend build
├── Dockerfile · docker-compose.yml · render.yaml · railway.json
└── start.ps1 · start.sh
```

Data: public British Airways customer booking dataset (50,000 booking attempts). It has no dates and no customer ID, so weekly traffic is an assumption (4 weeks by default, editable) and cross-device behaviour cannot be measured from it.
