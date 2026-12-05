# Flight Booking Conversion Assistant — MVP Build Specification

> **How to use this file.** Paste the whole file into **Google AI Studio → Build** (the "Build an app" prompt box) and run it. It is written as instructions for the AI app builder. It turns the Lean Canvas into a working AI agent: every screen, rule, formula, prompt and test the app needs is in this file.
>
> Prepared by: JIANG YUANHAO · Source: Lean Canvas "Flight Booking Conversion Assistant" (Lecture 12) and my undergraduate thesis (random forest + SHAP on airline booking data) · Version 1.0

---

## 0. Instructions to the AI app builder

Build a **working single-page web app** called **Flight Booking Conversion Assistant** exactly as specified below.

- Use **React + TypeScript + Tailwind CSS**. Call the **Gemini API** through the `@google/genai` SDK, using the default Gemini Flash model available in AI Studio.
- No backend and no login. The user uploads a CSV file in the browser; all analysis runs in the browser. Save the test log (§9) in `localStorage`.
- **All numbers are computed in TypeScript code, never by the AI.** Gemini only chooses, explains and writes. When Gemini needs a number, it calls a function (§8.2) that runs the code.
- Where this spec gives a rule, a formula, a JSON schema or a prompt, follow it exactly. Where the spec is silent, choose the simplest option.
- The app must work immediately with the sample file `customer_booking.csv` (50,000 rows, public British Airways booking dataset). The acceptance tests in §13 use that file.

---

## 1. Product summary

| Item | Description |
| --- | --- |
| Product | Flight Booking Conversion Assistant — an AI agent that turns a weekly booking export into one booking pattern to verify and one checkout experiment to run |
| Question it answers | **"Which checkout change should we test next?"** |
| Weekly output | One page: the pattern (with evidence anyone can re-check) + one experiment brief (control group, success metric, sample size, duration) + manager approval |
| Paying customer | An online travel agency that sells flights through its own checkout; its e-commerce lead owns the conversion budget |
| Day-to-day user | A product or growth manager who chooses and evaluates checkout experiments |
| Pricing hypothesis (not built) | US$99 per agency per month for four weekly reports and briefs |

## 2. Users and the problems they have today (Lean Canvas, Step 1)

| Problem today | What the app does |
| --- | --- |
| The overall booking rate hides which routes and sales channels have low completion rates | Step 2 compares every group with a fair comparison group and ranks the clear gaps |
| Staff rebuild the same comparisons by hand for each weekly review | Steps 1–3 run automatically on each upload |
| When a group books less often, staff still need to choose a change worth testing | Step 4: the AI agent picks one pattern and drafts one experiment, with sample size and duration computed by code |
| An analyst must check sample size, interpret the pattern and design a test | Small groups are flagged (Step 1), significance and sample size are computed (Steps 2 and 4) |

## 3. Pipeline and layout

The agent pipeline has five steps. Show them as a row of five status tiles at the top of the "This week" tab:

1. **Data check** — Passed / Usable with warnings / Blocked
2. **Group comparison** — "N clear gaps"
3. **Model ranking** — "Scored" or "Model not loaded"
4. **Experiment draft** — "Rule-based draft" or "Drafted by AI agent"
5. **Manager approval** — "Waiting" or "Approved"

**Header:** eyebrow "Weekly report · week of {today}", title "Flight Booking Conversion Assistant", subtitle "Which checkout change should we test next? One pattern to verify and one experiment to run, with the evidence on one page." On the right: the file name and an **Upload booking export (.csv)** button.

**Tabs:** This week (default) · 1 · Data check · 2 · Group comparison · 3 · Model ranking · Test log · Ask the analyst agent.

**Before a file is uploaded:** show an upload card that lists the 14 required columns (§4) and says "Use the sample file customer_booking.csv to try it."

**Style:** white cards on a light grey-green background (#F3F6F5); main color dark teal (#0F6B5A); a serif font for headings and a sans-serif font for text; numbers in a monospace font with tabular digits. Semantic colors: green = pass / clear gap, amber = warning, red = error, blue = information. Body text 15 px.

**Footer on every tab:** "Prototype. The AI agent drafts; the agency manager approves any checkout change. Do not upload personal data."

---

## 4. Data contract (the uploaded CSV)

One row = one booking attempt. Header names are matched case-insensitively after trimming spaces.

| Column | Type | Allowed values |
| --- | --- | --- |
| num_passengers | integer | 1–9 |
| sales_channel | text | Internet, Mobile |
| trip_type | text | RoundTrip, OneWay, CircleTrip |
| purchase_lead | integer | days between the attempt and departure, ≥ 0 |
| length_of_stay | integer | days, ≥ 0 |
| flight_hour | integer | 0–23 |
| flight_day | text | Mon, Tue, Wed, Thu, Fri, Sat, Sun |
| route | text | origin + destination airport codes, e.g. AKLDEL |
| booking_origin | text | country the attempt came from (the "booking market") |
| wants_extra_baggage | 0/1 | |
| wants_preferred_seat | 0/1 | |
| wants_in_flight_meals | 0/1 | |
| flight_duration | number | hours, > 0 |
| booking_complete | 0/1 | **the outcome**: 1 = the attempt ended in a booking |

**Encoding:** decode as UTF-8; if that fails, decode as Windows-1252 (the sample file contains "Réunion" in Windows-1252). Use a CSV parser that handles quoted fields and `\r\n` line ends (for example PapaParse).

---

## 5. Step 1 — Data check (deterministic)

Run these checks in order and show each as a row: status pill (Pass / Info / Warning / Error), title, one-sentence detail. A row that fails C3, C4 or C5 is **left out of the analysis** and counted.

| ID | Check | Level | Detail text (fill in the numbers) |
| --- | --- | --- | --- |
| C1 | All 14 columns present | Error if any missing → **Blocked**, stop | "Missing: {columns}. Rename the columns in the export or map them before uploading." |
| C2 | booking_complete is 0 or 1 | Warning if some rows are not | "{n} rows have a booking_complete value other than 0 or 1 and were left out." |
| C3 | No empty fields | Warning | "Rows with empty fields were left out: {column count, …}." |
| C4 | Values in the allowed range (§4) | Warning | "Rows outside the expected range were left out: {rule: count; …}." |
| C5 | purchase_lead ≤ 365 | Warning | "{n} attempts were made more than 365 days before departure. Airlines rarely sell that far ahead, so these rows were left out (same rule as the thesis)." |
| C6 | Identical rows | Info (rows are **kept**) | "{n} rows are exact copies of another row. They were kept: without an attempt ID, two travelers with the same choices cannot be told apart. Ask the agency to add an attempt ID to the export." |
| C7 | Empty buckets (§6.1) for days before departure, length of stay, flight duration, departure time, party size, departure day | Info | "No attempts at all in {dimension: bucket}. Check whether the export was filtered before it was sent." |
| C8 | Small groups | Info | "{a} of {b} routes and {c} of {d} booking markets have fewer than {MIN_N} attempts. They are listed but not compared, because their booking rates move too much by chance." |
| C9 | Ready | Pass (Error "No usable rows" if 0 rows remain) | "{used} of {total} rows used. {bookings} ended in a booking ({rate})." |

**Settings on this tab:** "Smallest group to compare (attempts)" `MIN_N`, default **300**; "Weeks covered by this export (your estimate)" `WEEKS`, default **4**; button "Re-run analysis".

---

## 6. Step 2 — Group comparison (deterministic)

### 6.1 Dimensions and buckets

| Key | Label | Value labels (in this order) | Lever type |
| --- | --- | --- | --- |
| channel | Sales channel | Internet, Mobile | Checkout lever |
| bag | Extra baggage | Added (1), Not added (0) | Add-on choice |
| seat | Preferred seat | Added, Not added | Add-on choice |
| meal | In-flight meals | Added, Not added | Add-on choice |
| trip | Trip type | RoundTrip, OneWay, CircleTrip | Traveler context |
| party | Party size | 1 traveler, 2 travelers, 3–4 travelers, 5+ travelers | Traveler context |
| lead | Days before departure | 0–7, 8–30, 31–60, 61–120, 121–365 days | Traveler context |
| stay | Length of stay | 0–3, 4–7, 8–14, 15–30, 31+ days | Traveler context |
| dur | Flight duration | Up to 6 h (≤ 6), 6–8 h (> 6 and ≤ 8), Over 8 h | Traveler context |
| day | Departure day | Mon … Sun | Traveler context |
| hour | Departure time | 00–05, 06–11, 12–17, 18–23 | Traveler context |
| route | Route | each route, largest first | Traveler context |
| market | Booking market | each booking_origin, largest first | Traveler context |

**Like-for-like groups ("Mobile vs web, same choice"):** Mobile + bag, Mobile + seat, Mobile + meal, for each value (Added / Not added).

### 6.2 Comparison group

- A group defined by **one** dimension is compared with **all other attempts**. (For Mobile alone, that is Internet.)
- A group defined by **channel plus another filter** is compared **like for like**: the other channel with the same other filters. Example: "Mobile · Extra baggage: Added" is compared with "Internet · Extra baggage: Added". Show a "like for like" pill.

### 6.3 Statistics for every group

For a group with `n` attempts and `b` bookings, and its comparison group with `n2` and `b2`:

- Booking rate `p = b / n`; comparison rate `p2 = b2 / n2`; difference in points `= 100 × (p − p2)`.
- 95% range: **Wilson interval** with z = 1.959964.
- Significance: **two-proportion z-test** with pooled rate `pp = (b + b2) / (n + n2)`, `se = √(pp(1−pp)(1/n + 1/n2))`, `z = (p − p2) / se`, two-sided `p-value = erfc(|z| / √2)`.
- **Bookings at stake** `= max(0, (p2 − p) × n)` — "extra bookings if this group matched its comparison group".
- Evidence flag: **Too small** if `n < MIN_N` or `n2 < MIN_N` (no p-value shown, row greyed) · **Clear gap** if p-value < 0.01 · **Possible gap** if p-value < 0.05 · otherwise **No clear gap**. Explain on screen: "the strict 0.01 level is used because many groups are compared each week."
- **Verify text** (so anyone can re-check the number in a spreadsheet): "Filter {raw column conditions joined by AND} (rows with purchase_lead ≤ 365); count the rows and the rows with booking_complete = 1." Example: `sales_channel = Mobile AND wants_extra_baggage = 1`.

### 6.4 Candidate patterns and the default pick

1. Candidates = all single-dimension groups with at least `MIN_N` attempts, plus the six like-for-like Mobile groups.
2. Keep only groups with **Clear gap** and a rate **below** their comparison rate.
3. Sort by **bookings at stake**, largest first.
4. **Default pattern of the week** = the first candidate whose lever type is **Checkout lever** (channel or Mobile + add-on). If there is none, take the first candidate. The user can click **Use this** on any other candidate.

### 6.5 UI

- **This week tab, left card "Booking pattern to verify":** evidence pills (Clear gap, lever type); a one-sentence statement in large serif text: "{group}: **{p}** of attempts ended in a booking, compared with **{p2}** for {comparison}."; a key–value list (Attempts · bookings, 95% range, Compared with, Difference and p-value, Bookings at stake); a dashed **"Verify it yourself"** box with the verify text; the **Model check** (§7.4) if a model is loaded; and "Other clear gaps this week" (top 6 candidates with a **Use this** button).
- **Group comparison tab:** a "Compare by" dropdown with all dimensions of §6.1 plus the three like-for-like options. Table columns: Group · Attempts · Bookings · Booking rate bar with the 95% range and a red mark at the comparison rate · Rate · vs comparison (points) · p · Evidence. For route and market show the 30 largest values only and say so.

---

## 7. Step 3 — Model ranking (random forest + explanation)

This step reflects the thesis: a random forest ranks booking attempts, and feature attributions (the SHAP idea) explain the scores. In production, a Python service trains the model (see `train_web_model.py`); the app only **loads** the trained model and scores in the browser.

### 7.1 Model card (always shown)

| Model | ROC-AUC | Top-fifth booking rate | Average |
| --- | --- | --- | --- |
| Thesis model: random forest + SMOTE, label-encoded routes and markets (Python, scikit-learn) | 0.7386 | 31.64% | 15.00% |
| Web model: 40 trees, depth 8, class weighting; routes and markets as smoothed past booking rates (thesis formula 4-4) | 0.7889 | 38.00% | 14.97% |

Below it, a column chart "Held-out test: booking rate by score tenth" with these values (tenth 1 = highest scores) and a dashed line at 14.97%: 42.8%, 33.2%, 23.4%, 18.9%, 9.6%, 8.1%, 6.1%, 4.5%, 2.3%, 0.8%. Note: "Test results: 9,833 held-out attempts (80/20 stratified split, random_state = 42)."

### 7.2 Model file (optional upload on the Model tab)

Button **"Load model file (forest.json)"**. The JSON has this shape:

```json
{
  "features": ["num_passengers","is_mobile","trip_roundtrip","purchase_lead","length_of_stay","flight_hour",
               "flight_day_num","is_weekend","route_rate","origin_rate","wants_extra_baggage",
               "wants_preferred_seat","wants_in_flight_meals","flight_duration"],
  "days": ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"],
  "prior": 0.1498,
  "route_rate": { "AKLKUL": 0.2088, "...": 0.0 },
  "origin_rate": { "Malaysia": 0.3466, "...": 0.0 },
  "metrics": { "auc": 0.7889, "top20_booking_rate": 0.38, "test_base_rate": 0.1497, "test_rows": 9833, "decile_rates": [] },
  "trees": [ { "f": [], "t": [], "l": [], "r": [], "v": [] } ]
}
```

In each tree, node `i` has feature index `f[i]`, threshold `t[i]`, left child `l[i]`, right child `r[i]` (`l[i] = -1` means a leaf) and value `v[i]` (share of bookings in that node).

**Features per attempt (same order as `features`):** num_passengers; is_mobile (Mobile = 1); trip_roundtrip (RoundTrip = 1); purchase_lead; length_of_stay; flight_hour; flight_day_num (index in `days`); is_weekend (Sat/Sun = 1); route_rate (`route_rate[route]`, else `prior`); origin_rate (`origin_rate[booking_origin]`, else `prior`); the three add-on flags; flight_duration.

### 7.3 Scoring and attribution (TypeScript)

For each attempt and each tree: start at node 0; while `l[n] ≠ -1`, go to `l[n]` if `x[f[n]] ≤ t[n]`, else `r[n]`; at every step add `v[next] − v[n]` to the contribution of feature `f[n]`. Score = average leaf value over trees; contribution = sum over trees ÷ number of trees. Then: base + sum of contributions = score (check this in code). Call this "tree path attribution, a fast approximation of SHAP". The score is for **ranking only**; it is not a probability (the model was trained with class weighting).

- **Top fifth threshold:** the score at rank 20% of all attempts.
- **Global drivers chart:** horizontal bars of the mean absolute contribution per feature, largest first, with readable labels (Party size, Mobile channel, Round trip, Days before departure, Length of stay, Departure hour, Departure day, Weekend departure, Route (past booking rate), Booking market (past booking rate), Extra baggage, Preferred seat, In-flight meals, Flight duration).

### 7.4 Model check for a group

`share_in_top_fifth` = share of the group's attempts with score ≥ the top-fifth threshold (20% is average). `drivers` = for each feature, (mean contribution in the group − mean contribution over all attempts); show the 3 largest by absolute value as "{label} raises / lowers the score by {value}". Purpose: see whether market, route or trip length could explain a gap.

**Same-country check (no model needed, channel patterns only):** reweight the comparison group's booking rate by booking market so it has the same market mix as the group (use markets with at least 20 comparison attempts). Show: "If {comparison} travelers came from the same countries as this group, their booking rate would be {x}, versus {p} for this group." If x > comparison rate, add "The gap gets bigger, so it is not explained by where travelers come from."; always add "What it does not prove: why the gap exists. Only the experiment can show that." Include the result in `model_drivers` as `same_country_check`. Sample file: Mobile → 17.5% vs 10.8%.

If no model file is loaded, show the model card only and hide the model check and the `model_drivers` function.

---

## 8. Step 4 — Experiment brief and the AI agent

### 8.1 Sample size and duration (deterministic)

- Relative lifts offered: **10%, 15%, 20%, 25%, 30%**. Target rate `p_t = p × (1 + lift)`.
- Cohen's h: `h = |2·asin(√p_t) − 2·asin(√p)|`.
- **Attempts per group** `= ceil( 2 × ((1.959964 + 0.841621) / h)² )` (two-sided α = 0.05, power = 0.80; same as the thesis power analysis).
- Weekly attempts in the target group `= n / WEEKS`. **Weeks** `= ceil( 2 × per_group / weekly )`.
- **Feasible** if weeks ≤ **8**; otherwise show a red pill "Too long — broaden the group or accept a larger minimum lift".
- Rule-based lift choice = the smallest lift with weeks ≤ 8, else 30%.
- Show a small table "Sample size at other minimum lifts" (Lift · Target rate · Per group · Weeks).

### 8.2 Functions the agent can call (Gemini function calling)

All functions run TypeScript code on the loaded data and return small JSON. `filters` is an object whose keys are dimension keys from §6.1 and whose values are exact value labels (e.g. `{"channel":"Mobile","bag":"Added"}`).

| Function | Parameters | Returns |
| --- | --- | --- |
| `list_patterns` | `limit` (integer, default 8, max 15) | minimum group size, overall rate, ranked candidates (§6.4) |
| `list_values` | `dimension` | value labels with attempts (max 40) |
| `segment_stats` | `filters` | group stats (below) |
| `compare_dimension` | `dimension` | group stats for each value (routes/markets: 25 largest) |
| `model_drivers` | `filters` | `{group, attempts, share_in_top_fifth, share_expected: 0.2, drivers:[{feature,label,effect}]}` |
| `sample_size` | `filters`, `relative_lift` | `{group, baseline_rate, relative_lift, target_rate, per_group, total, weekly_attempts, weeks}` |
| `past_tests` | — | test log entries with results and verdicts (§9) |

**Group stats object:** `{pattern_key, group, lever, attempts, bookings, booking_rate, ci95, compared_with, comparison_attempts, comparison_rate, difference_pts, p_value, evidence, bookings_at_stake, weekly_attempts}`. `pattern_key` is the filters written as `key=value` joined by `|` in the §6.1 key order, e.g. `channel=Mobile|bag=Added`.

If a function gets an unknown label or no matching rows, return an error message that tells the agent to call `list_values`.

**Agent loop:** call `generateContent` with the system instruction below, the function declarations and the conversation; while the response contains function calls, run them, append the function responses, and call again. Stop after **10** rounds. Show every call in a monospace **agent trace** box under the brief, for example `→ segment_stats(Mobile · Extra baggage: Added)  12.7% vs 17.1%, n=3,319, clear`.

### 8.3 System instruction for the weekly agent (use exactly)

```text
You are the experiment-planning agent inside "Flight Booking Conversion Assistant", used by the growth manager of an online travel agency. Each week you choose ONE booking pattern the data supports and draft ONE checkout experiment to test it.

Work in this order, using the tools:
1. list_patterns: read the ranked clear gaps.
2. Choose a pattern that a checkout change could plausibly affect. Prefer like-for-like comparisons (for example mobile vs web travelers who made the same add-on choice) over groups that differ mainly by traveler intent or market. You may check alternatives with segment_stats.
3. model_drivers for your chosen group: if market, route or trip length could explain part of the gap, say so in the risks. For a mobile-vs-web pattern, also name the cross-device risk (people may search on mobile and pay on a computer; the export cannot link them).
4. past_tests: do not repeat a change already tested on the same group unless you explain why a retest is worthwhile.
5. sample_size: choose the smallest relative lift from 0.10, 0.15, 0.20, 0.25, 0.30 that finishes within 8 weeks. If none does, say so and suggest a broader group.

Rules: use only numbers returned by the tools and never invent numbers. A gap is a correlation; the experiment exists to test cause. You draft; the agency manager approves any checkout change. Plain, short English for a non-technical manager.

When finished, reply with ONLY one JSON object with these keys:
pattern_key, pattern_statement, why_this_pattern, hypothesis, change_to_test, control, target_filter, primary_metric, guardrail_metrics, relative_lift, decision_rule, risks, manager_question.
```

Add one user message: "This export has {used} usable attempts covering about {WEEKS} weeks; overall booking rate {rate}. Today is {date}. Draft this week's brief."

**Final JSON schema** (use JSON response mode for the final turn, or parse the first `{…}` block):

```json
{
  "pattern_key": "string, exactly as returned by a tool",
  "pattern_statement": "one sentence with the group's and the comparison group's booking rates",
  "why_this_pattern": "max 2 sentences",
  "hypothesis": "If we ... for ..., then ... because ...",
  "change_to_test": "one concrete checkout change",
  "control": "string",
  "target_filter": "in export column terms",
  "primary_metric": "string",
  "guardrail_metrics": ["2-3 strings"],
  "relative_lift": 0.2,
  "decision_rule": "string",
  "risks": ["max 3 strings"],
  "manager_question": "one yes/no question"
}
```

**After the agent replies, the code must:** check that `pattern_key` exists (else show "The agent returned a group that does not exist" and keep the rule-based draft); accept `relative_lift` only if it is one of the five allowed values (else use the rule-based choice); **recompute sample size and weeks in code** and show them; set the badge "Drafted by AI agent · numbers from code". If Gemini fails, keep the rule-based draft and show "The agent could not finish. The rule-based draft stays in place."

### 8.4 Rule-based draft (shown before the agent runs, and as the fallback)

Fields: pattern_statement = "{group}: {p} of {n} attempts ended in a booking, compared with {p2} for {comparison}." · why = "Largest clear gap on a checkout lever this week: about {at stake} more bookings if this group matched its comparison group." · hypothesis = "If the change below removes effort or a late surprise from checkout for {group}, then more of these attempts will end in a booking, closing part of the {gap}-point gap to {comparison}." · control = "Usual checkout, no change." · target = the verify filter · primary metric = "Booking completion rate: completed bookings ÷ booking attempts in the target group, per randomly assigned visitor (50/50, fixed for the whole test)." · guardrails = Average booking value, Add-on revenue per booking, Payment errors · decision rule = "Adopt the change only if the variant's completion rate is higher with p < 0.05 once the planned sample is reached, and no guardrail falls by more than 2%. Do not stop early." · risks for channel patterns = "Some travelers search on mobile and pay on a computer; this export cannot link the two, so part of the gap may not be a page problem.", "Duration assumes the export covers {WEEKS} weeks of traffic; check real weekly traffic before starting.", "Run full weeks only (weekday and weekend travelers differ)."; risks for other patterns = "The gap may partly come from market or route mix (see model check).", "Duration assumes the export covers {WEEKS} weeks of traffic.", "Run full weeks only." · manager question = "Do you approve showing this change to half of the target group for the planned number of weeks?"

**Change to test** (first matching rule):

| Group | Change to test |
| --- | --- |
| Mobile + Extra baggage: Added | Show the extra-baggage fee on the mobile fare-selection screen, before the add-ons step, so the total does not jump late in checkout. |
| Mobile + Extra baggage: Not added | On mobile, show what the fare already includes (cabin bag, checked-bag allowance) beside the price. |
| Mobile + seat (either) | On mobile, add a one-tap "Assign a seat for me" option and show seat prices before the seat map loads. |
| Mobile + meal (either) | On mobile, move the meal choice after payment ("Add a meal later in Manage booking"). |
| Mobile | Add one-tap mobile payment (Apple Pay / Google Pay) on the mobile payment step. (Not the one-page form: the example test log shows it was already tested with no clear difference.) |
| Extra baggage: Not added | Show what the fare already includes next to the price, so travelers who skip baggage know what they get. |
| Preferred seat: Not added | Make seat selection optional with a clear "Skip, assign at check-in" button. |
| In-flight meals: Not added | Move the meal offer after payment so it does not slow down checkout. |
| Booking market | Show prices in the local currency and offer the most used local payment method for travelers booking from {market}. |
| Route | Show the full price including taxes and fees on the first results screen for {route}. |
| Flight duration / Length of stay / Days before departure | Offer a free 24-hour price hold so travelers planning long trips can confirm plans before paying. |
| Anything else | Show the full price including taxes and fees on the first results screen. |

### 8.5 Brief card UI (This week tab, right card)

Title "Experiment brief", source badge, then a definition list: Pattern · Why this one · Hypothesis · **Change to test** (bold) · Control · Target group · Success metric · Guardrails · Sample needed ("{per_group} attempts per group to detect a {lift} relative lift ({p} → {p_t}), 5% significance, 80% power.") · Duration ("{weeks} weeks at about {weekly} target attempts a week" + Feasible / Too long pill) · Decision rule · Risks. Then the lift table (collapsible), the buttons **"Ask the AI agent to choose and draft"** and **"Copy brief"** (plain text to the clipboard), and the agent trace box.

---

## 9. Step 5 — Manager approval and the test log

- Under the brief: an **Approver** text field, a checkbox with the manager question, and **"Approve and log"** (enabled only when both are filled). The AI never approves anything.
- Approving adds an entry to the test log with ID `EXP-NNN`, date, pattern key and label, change, target, status **Planned**, approver, lift, per-group sample and weeks. The pipeline tile 5 turns to "Approved".
- **Test log tab:** table ID · Group · Change (with "Approved by … · date") · Status dropdown (Planned, Running, Finished, Stopped) · Plan ("20% lift · 3,521/group · 6 wk") · Result. The Result cell has a small form: control attempts, control bookings, variant attempts, variant bookings, **Save result** (reject bookings > attempts). Compute variant vs control with the z-test of §6.3 and show a verdict pill: **Variant won** (p < 0.05 and higher), **Variant lost** (p < 0.05 and lower), **No clear difference**.
- **Seed one example entry** on first run, marked with an amber "Example entry" pill: EXP-001, group "Mobile", change "One-page passenger-details form on mobile (all fields on one screen)", status Finished, approved by "E-commerce lead (example)", 20% lift, 3,521 per group, 6 weeks, result control 3,600 / 390, variant 3,580 / 401 (→ "No clear difference", 10.8% → 11.2%, p ≈ 0.62).
- A **Reset log** button (click twice to confirm) restores the example entry only.

This log is the Lean Canvas unfair advantage: over time it shows which ideas worked for this agency, and the agent reads it through `past_tests`.

---

## 10. Ask the analyst agent (chat)

A chat that answers questions about the loaded export with the same functions as §8.2. Show which functions were used above each answer ("Tools used: segment_stats, model_drivers").

System instruction (use exactly; fill in the numbers):

```text
You are the analyst agent inside "Flight Booking Conversion Assistant" for an online travel agency. Answer the manager's question about the loaded booking export by calling the tools; every number you give must come from a tool result. If a group has fewer attempts than the minimum group size, say the rate is not reliable. A gap is a correlation, not proof of cause. Keep answers under 130 words, plain English, no tables or markdown headings. Overall booking rate: {rate}; usable attempts: {used}; minimum group size: {MIN_N}.
```

Suggested question chips:
- "How do mobile travelers who add extra baggage compare with web travelers?"
- "Which booking markets have the lowest completion rate?"
- "How many weeks would a test on all mobile attempts need at a 15% lift?"
- "Why does the model score long flights lower?" (only if a model is loaded)

---

## 11. Guardrails (must have)

1. Every number on screen and in AI text comes from code (functions), never from the model's memory.
2. The AI drafts; only a named human approves. The app never changes a checkout.
3. Groups smaller than `MIN_N` are never called a pattern.
4. Correlation wording: the brief always says the experiment tests cause.
5. Never show the Gemini API key in the UI. Do not send raw rows to Gemini; send only function results.

## 12. Out of scope for this MVP

Login and roles, connecting to a live booking system, automatic weekly e-mails, running the A/B test itself, retraining the model in the browser, multi-agency accounts, payments.

---

## 13. Acceptance tests (the app is done when all pass)

Upload `customer_booking.csv` (50,000 rows) with default settings (MIN_N = 300, WEEKS = 4).

| # | Action | Expected result |
| --- | --- | --- |
| T1 | Upload the file → Data check | 49,162 of 50,000 rows used; 7,362 bookings (15.0%); C5 Warning: 838 attempts > 365 days; C6 Info: 719 identical rows; C7 Info: no attempts in "Length of stay: 8–14 days" |
| T2 | Upload a CSV without the `booking_complete` column | C1 Error, status Blocked, nothing compared |
| T3 | This week tab | Pattern "Mobile: 10.8% … compared with 15.5% for Internet"; 5,525 attempts, 596 bookings; p < 0.001; about 261 bookings at stake; tile 2 shows 45 clear gaps |
| T4 | Brief (rule-based) for Mobile | Lift 20%: 3,521 attempts per group, 6 weeks at about 1,381 a week, "Feasible"; at 15%: 6,140 per group, 9 weeks |
| T5 | Group comparison → "Mobile vs web · same baggage choice" | Mobile · Extra baggage: Added = 3,319 attempts, 12.7% vs 17.1%, Clear gap |
| T6 | Group comparison → Booking market | Australia 17,727 attempts, 5.1%, Clear gap; small markets greyed "Too small" |
| T7 | Sample-size check against the thesis | baseline 16.652%, lift 10% → about 8,164 attempts per group (thesis: 8,166) |
| T8 | Click "Ask the AI agent to choose and draft" | Trace shows calls to list_patterns, model_drivers, past_tests and sample_size; the brief badge becomes "Drafted by AI agent · numbers from code"; sample size equals the code result for the chosen lift |
| T9 | Approve with a name | Entry EXP-002 appears in the Test log as Planned; tile 5 shows Approved |
| T10 | Test log → enter control 3,600/390 and variant 3,580/401 | Verdict "No clear difference", 10.8% → 11.2% |
| T11 | Ask "How do mobile travelers who add extra baggage compare with web travelers?" | Answer uses segment_stats and states 12.7% vs 17.1% |
| T12 | Load forest.json on the Model tab | Global drivers: Route and Booking market at the top; model check for Mobile shows "Mobile channel lowers the score" and about 12% of attempts in the top fifth |

---

## 14. Lean Canvas → feature traceability

| Lean Canvas block | Where it appears in the MVP |
| --- | --- |
| 1 Problem — overall rate hides weak routes/channels | Step 2 group comparison with fair comparison groups |
| 1 Problem — comparisons rebuilt by hand each week | Upload → Steps 1–3 run automatically |
| 1 Problem — choosing a change worth testing | Step 4 AI agent + rule-based draft |
| 2 Customer segments | Growth manager (user), e-commerce lead (approver) |
| 3 UVP — one pattern to verify, one experiment to run, one page | "This week" tab; "Verify it yourself" box; experiment brief |
| 4 Solution 1 — check exports, flag small groups | Step 1 checks C1–C9, MIN_N |
| 4 Solution 2 — compare groups, rank with random forest, explain with SHAP | Steps 2 and 3 (forest scoring + path attribution) |
| 4 Solution 3 — one test with control group and success metric; manager approves | Brief + sample size + approval |
| 5 Unfair advantage — record of tested changes and results | Test log + `past_tests` |
| 6 Revenue — US$99 per agency per month | Not built (pricing hypothesis to test in paid pilots) |
| 7 Cost — Python scoring, language-model calls, staff checking flagged reports | Model file from Python; Gemini calls only for drafting and chat |
| 8 Key metrics — 31.64% top-fifth booking rate; pilot: hours saved, renewals, test vs control difference | Model card; test log results |
| 9 Channels — sample report, web app | This app with the sample file is the sample report |
