# FlightPulse AI — Flight Booking Conversion Assistant

**Win back the flight bookings you are about to lose.** FlightPulse predicts whether each unfinished booking attempt would still buy, explains why, and picks the follow-up that pays most — an agent call, a 24-hour price lock, a reminder, or nothing. A random hold-out group proves how many bookings the follow-up really added.

预测每一次没完成的机票预订还会不会买，解释原因，算出最划算的跟进方式（客服电话、锁价、提醒或不联系），再用随机对照组证明跟进真正多带来了多少订单。

Built from the Lean Canvas in [`docs/Flight_Booking_Lean_Canvas.md`](./docs/Flight_Booking_Lean_Canvas.md) ([PDF](./docs/Flight_Booking_Lean_Canvas.pdf)); demo script in [`docs/Demo_Script_EN_CN.md`](./docs/Demo_Script_EN_CN.md).

| | |
| --- | --- |
| Author（作者） | JIANG YUANHAO — course "Building Your Own AI Business Model" |
| Live demo（在线演示） | <https://flight-ai.top> — one-click demo roles; the demo is restored every night and uploads are deleted after 2 hours |
| Status（状态） | Course prototype. Prediction, explanation, decision and measurement maths are tested; it has not yet run a pilot with a real travel agency |
| Data（数据） | Public British Airways customer booking sample, 50,000 attempts (no prices, dates or customer IDs) |

### Why this problem（为什么做这个）

- Flight checkouts lose most visitors: SaleCycle's data from 90+ travel brands put airline booking abandonment at about 88% and online travel overall at about 81% ([PhocusWire](https://www.phocuswire.com/Tracking-280-million-online-travel-bookings)). Across all of e-commerce the average is about 70% ([Baymard Institute, 50 studies](https://baymard.com/lists/cart-abandonment-rate)).
- Mobile converts worse: on travel and hospitality sites in 2023, desktop visitors converted at 7.6% and mobile visitors at 2.6% (Contentsquare via [Statista](https://www.statista.com/statistics/1350599/conversion-rate-travel-tourism-websites-by-device-worldwide/)). The BA sample shows the same direction: mobile 10.8% vs web 15.5%.
- Most agencies send the same abandoned-booking e-mail to everyone (or nothing) and never measure whether it caused a booking. The hard part is deciding *who* to contact, *how*, and proving it worked — that is the job of this assistant.

（机票结账流失率很高。旅行社通常给所有人发同样的提醒或干脆不发，也从不测量有没有用。难点是决定联系谁、怎么联系，并证明有效，这正是本工具要做的。）

---

## 1. What it does（功能）: predict → explain → decide → prove

| Step (page) | What happens | Who does it |
| --- | --- | --- |
| **1 · Win-back list** | Every attempt that did not end in a booking gets a **booking chance**. Code compares each follow-up's expected gain — `chance × win-back rate × margin − contact cost − incentive` — and picks the best (agent call, price lock, reminder, or none), with a daily cap on agent calls. Shows the plan per action, expected bookings and profit, a profit curve and the ranked list with reasons. | Model + code |
| AI briefing | An LLM agent calls tools (`get_plan_summary`, `get_group_profile`, `get_campaign_results`) and writes a team briefing and the three follow-up messages. Without an API key it uses rule-based templates and says so. | LLM + code |
| **2 · Booking chance & reasons** | Per attempt: booking chance vs a typical attempt, each factor's push in percentage points (tree path attribution, a fast SHAP approximation), a sanity check against similar attempts, the gain of each follow-up, and a **what-if** editor that re-scores a changed attempt. Below: the average effect of every factor value across all attempts. | Model |
| **3 · Campaigns & proof** | Turn the list into a campaign: a random **hold-out group** (10% by default) is not contacted. A manager approves; the list is exported with messages; outcomes are recorded; the app measures the real uplift per action (two-proportion z-test), extra bookings, profit and return — and can replace assumed win-back rates with the measured ones. | Human + code |
| **4 · Model studio** | Train or upload the random forest; hold-out AUC and top-fifth rate; **calibration** (predicted vs observed), **gains** curve, distribution of chances. | Code (scikit-learn) |
| 5 · Data check | Required columns, outcomes, value ranges, duplicates, small groups (checks C1–C9); column mapping for other exports. | Code |

**Score new open attempts:** on the Win-back list, upload a CSV of today's unfinished attempts (same columns, no `booking_complete` needed) or try the bundled sample — each row gets a chance, reasons and a follow-up, downloadable as CSV.

**How the booking chance is made:** the random forest (trained with balanced class weights) ranks attempts; isotonic regression on attempts with known outcomes turns the score into a calibrated chance — "of attempts that scored like this one, X% booked". Reasons are scaled so they add up to the difference from a typical attempt.

**Checkout insights (secondary):** the original weekly brief is still there — segment comparison with Wilson ranges, z-tests and a same-country check, an LLM agent that drafts one checkout A/B test, server-side ICE priority, and the experiment log with SRM checks.

### Pilot metrics, model health and weekly reports（试点指标、模型健康、周报）

The **Pilot metrics & model health** page measures the Lean Canvas key metrics from the workspace's own records:

| Metric | How it is measured |
| --- | --- |
| Extra bookings & profit (win-back) | Finished campaigns: contacted vs hold-out booking rate × contacts; profit after contact costs and incentives; compared with the USD 99/month price. The example CMP-001 is excluded |
| Test win rate / approval rate | Checkout experiments; example entries such as EXP-001 are excluded |
| Draft adoption | AI drafts that became a campaign or an experiment (each draft is stored as an *agent run*) |
| Time saved | Weeks with a saved report × hours per report (Admin sets hours and staff cost) |
| Model health | ROC-AUC and top-fifth rate on the current export vs the hold-out test; flagged when the export *is* the training data |
| Data drift | Population Stability Index per dimension between the training export and the current one → *healthy / watch / retrain* |

**Weekly one-page report** (printable HTML, saved every Monday 08:00 by a scheduled job): the win-back plan with the top of the list, the last measured campaign, the checkout pattern and experiment, data checks and the model.

## 2. Read this before a demo（演示前必读）

**The AI agent needs an LLM API key.** Without one, the briefing, the checkout brief and the chat use built-in rules instead, and the UI labels them "no AI used". Add a key on the **Workspace & AI** settings page (Admin) or in `.env` (`GEMINI_API_KEY=...`). If a key is set but the call fails, the trace shows the error and the draft is labelled rule-based.
（没有配置 API key 时，简报、结账方案和问答由规则生成，页面会明确标注"未使用 AI"。演示前请先配置 Gemini key。）

**Simulated dataset.** The upload dialog offers "Simulated demo data (6,000 rows)". It is generated by code in `backend/app/routers/dataset_router.py`; its rates (desktop vs mobile, mobile-to-desktop switching, order values) are set by the generator. Use it only to show how column mapping, cross-device stats and revenue maths work, never as evidence.
（"模拟演示数据"是代码生成的，其中的比例是写死的，只能用来演示功能，不能当作发现。）

**Money is an estimate.** The British Airways sample has no prices, so value per booking is the workspace's assumption (default USD 420 at 12% margin, editable in Settings). The UI labels it.
（英航数据没有价格：每单价值按工作空间的假设计算，默认 420 美元、毛利 12%，页面会标注。）

**Win-back rates are assumptions until measured.** Defaults: reminder wins back 5% of the buying intent at USD 0.05, price lock 10% at USD 0.60 plus a 2% incentive on booking, agent call 20% at USD 3.50 (max 40 calls a day). Admins can change them on the Campaigns page; a finished campaign replaces them with measured values.
（各种跟进的挽回比例在测量前都是假设，管理员可以修改；活动结束后可以换成实测值。）

**In-sample scores.** The bundled model was trained on the bundled export, so its chances on that export are slightly optimistic; the app says so. Upload a newer export or score a new file for a real test. CMP-001 is an example campaign with simulated results.
（内置模型是在同一份数据上训练的，概率略偏乐观，页面会提示。CMP-001 是模拟结果的示例活动。）

**A pattern is a correlation.** Reasons and segment gaps show what the model learned, not proven causes; hold-out groups and A/B tests test cause.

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

On first start the app creates the **SkyPath Airlines & OTA** workspace with the 50,000-row British Airways sample, the pre-trained random forest, the example experiment `EXP-001` and the example campaign `CMP-001` (example entries with simulated results, not evidence).

Click a role card on the login page, or sign in with password `demo1234`:

| Role | Email | Can do |
| --- | --- | --- |
| Analyst (Growth PM) | `growth@skypath-ota.com` | Upload/map CSVs, see the win-back list and reasons, run the agents, **submit** campaigns and briefs for approval |
| Approver (E-Commerce Lead) | `lead@skypath-ota.com` | Analyst rights + approve/reject campaigns and briefs, record campaign and experiment results |
| Admin (Platform Admin) | `admin@skypath-ota.com` | All of the above + follow-up costs and win-back rates, workspace settings and AI keys, train/upload/activate models, restore the demo |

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

The suite checks the build-spec acceptance tests (§13 T1–T12) on the bundled data, plus column mapping, role enforcement, key handling, simulated-data labels, SRM detection and model retraining. `test_winback_api.py` covers booking chances, reasons, what-if, the win-back plan and settings, the AI briefing, the campaign lifecycle with hold-out groups and learning, and scoring a new file. `test_ops_api.py` covers agent-run tracking, server-side ICE, pilot metrics, model health, weekly reports, sign-in and registration limits, the AI usage limit, backups, migrations and the demo reset; `test_units.py` covers calibration, reasons, plan economics, campaign measurement, limits, PSI, metrics, report escaping, backups and the schedule.

GitHub Actions (`.github/workflows/tests.yml`) runs the backend tests and the frontend type check and build on every push and pull request; `ui-screenshots.yml` starts the app and saves screenshots of the main pages.

---

## 8. Repository structure（目录）

```text
├── backend/
│   ├── app/
│   │   ├── main.py                  # FastAPI entry point, serves the built SPA, /api/health
│   │   ├── models.py                # SQLAlchemy: users, workspaces, datasets, models, campaigns, experiments, agent runs, reports, audit log
│   │   ├── auth.py                  # JWT, bcrypt, roles, encrypted secrets
│   │   ├── services/
│   │   │   ├── schema_mapper.py     # CSV column aliases and value normalisation
│   │   │   ├── analytics_engine.py  # C1–C9 checks, Wilson CI, z-test, same-country check, SRM
│   │   │   ├── ml_engine.py         # scikit-learn random forest training, scoring, path attribution
│   │   │   ├── llm_gateway.py       # LLM tool-calling loop (Gemini, OpenAI, Anthropic, DeepSeek) + rule-based fallback
│   │   │   ├── predict.py           # Calibrated booking chance, reasons, global effects, what-if, scoring new files
│   │   │   ├── actions.py           # Follow-up economics, win-back plan, hold-out groups, campaign measurement
│   │   │   ├── pilot_metrics.py     # Lean Canvas key metrics, PSI drift, ranking quality, model-health verdict
│   │   │   ├── report.py            # Printable weekly one-page report
│   │   │   ├── guards.py            # AI usage, sign-in and registration limits
│   │   │   ├── jobs.py              # In-app scheduler: backups, weekly reports, demo clean-up
│   │   │   ├── backup.py · migrations.py · demo.py
│   │   │   └── seed.py              # Demo workspace, BA sample, model, EXP-001
│   │   └── routers/                 # REST API
│   ├── data/                        # customer_booking.csv (BA sample), forest.json, sample_open_attempts.csv
│   └── tests/
├── frontend/                        # React + TypeScript + Tailwind + Vite (EN / 中文)
├── docs/                            # Lean Canvas, build spec, demo script
├── .github/workflows/tests.yml       # CI: backend tests + frontend build
├── Dockerfile · docker-compose.yml · render.yaml · railway.json
└── start.ps1 · start.sh
```

Data: public British Airways customer booking dataset (50,000 booking attempts). It has no dates and no customer ID, so weekly traffic is an assumption (4 weeks by default, editable) and cross-device behaviour cannot be measured from it.
