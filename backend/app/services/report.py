"""The one-page weekly report: one pattern to verify, one experiment to run, and the evidence for both.

`build_report_payload` collects plain numbers (stored as JSON in weekly_reports, so an old report
always shows what was known that week). `render_report_html` turns a payload into a printable page
(browser → Print → Save as PDF). Every value from data is escaped.
"""

from __future__ import annotations

from datetime import datetime, timezone
from html import escape
from typing import Any, Optional

from .pilot_metrics import iso_week


def _pct(x: Optional[float], d: int = 1) -> str:
    return "—" if x is None else f"{100 * x:.{d}f}%"


def _int(x: Optional[float]) -> str:
    return "—" if x is None else f"{int(round(x)):,}"


def build_report_payload(
    *,
    workspace_name: str,
    snap_info: dict[str, Any],
    ds: dict[str, Any],
    seg: Optional[dict[str, Any]],
    brief: Optional[dict[str, Any]],
    candidates: list[dict[str, Any]],
    model_info: Optional[dict[str, Any]],
    model_check: Optional[dict[str, Any]],
    country_check: Optional[dict[str, Any]],
    created_by: str,
    now: Optional[datetime] = None,
) -> dict[str, Any]:
    now = now or datetime.now(timezone.utc)
    pattern = None
    if seg:
        pattern = {
            "label": seg["label"],
            "key": seg["key"],
            "n": seg["n"],
            "b": seg["b"],
            "rate": seg["rate"],
            "ci": seg.get("ci"),
            "cmp_label": seg["cmp"]["label"],
            "cmp_n": seg["cmp"]["n"],
            "cmp_rate": seg["cmp"]["rate"],
            "diff": seg["diff"],
            "p": seg["p"],
            "at_stake": seg.get("at_stake"),
            "lever_label": seg.get("lever_label", ""),
            "verify": seg.get("verify", ""),
        }
    return {
        "version": 1,
        "workspace": workspace_name,
        "week": iso_week(now),
        "generated_at": now.isoformat(timespec="minutes"),
        "created_by": created_by,
        "dataset": {
            "name": snap_info.get("name"),
            "period": snap_info.get("period_label"),
            "total_rows": ds.get("total_rows"),
            "usable_rows": ds.get("usable_rows"),
            "bookings": ds.get("bookings"),
            "rate": ds.get("rate"),
            "weeks": ds.get("weeks"),
            "simulated": bool(snap_info.get("simulated")),
            "checks": [{"level": c["level"], "title": c["title"], "detail": c["detail"]} for c in ds.get("checks", [])],
        },
        "pattern": pattern,
        "same_country_check": country_check,
        "model_check": model_check,
        "brief": brief,
        "source": (brief or {}).get("source", "rules"),
        "other_gaps": [
            {"label": c["label"], "rate": c["rate"], "cmp_rate": c["cmp"]["rate"], "n": c["n"], "at_stake": c.get("at_stake")}
            for c in candidates[:6]
            if not seg or c["key"] != seg["key"]
        ][:5],
        "model": model_info,
    }


_CSS = """
:root{--ink:#14181f;--muted:#5b6472;--line:#d9dee6;--accent:#4f46e5;--good:#11734b;--warn:#8a5a00;--bad:#b42318}
*{box-sizing:border-box}body{margin:0;background:#f4f6f9;color:var(--ink);font:14px/1.5 "Segoe UI",system-ui,-apple-system,sans-serif}
main{max-width:880px;margin:24px auto;background:#fff;border:1px solid var(--line);border-radius:10px;padding:28px 32px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:15px;margin:22px 0 8px;padding-bottom:4px;border-bottom:1px solid var(--line)}
.meta{color:var(--muted);font-size:12.5px}.big{font-size:17px;margin:6px 0 10px}
table{border-collapse:collapse;width:100%;font-size:13px}td,th{text-align:left;padding:5px 6px;border-bottom:1px solid var(--line);vertical-align:top}
th{color:var(--muted);font-weight:600;width:34%}.num{font-variant-numeric:tabular-nums}
.pill{display:inline-block;border-radius:99px;padding:1px 8px;font-size:11.5px;font-weight:600;background:#eef0ff;color:var(--accent)}
.warn{background:#fff4dc;color:var(--warn)}.bad{background:#fde7e5;color:var(--bad)}.good{background:#e3f4ec;color:var(--good)}
.box{border:1px dashed var(--line);border-radius:8px;padding:8px 10px;background:#fafbfc;font-size:13px}
ul{margin:4px 0;padding-left:18px}.grid th{width:auto}.grid td{white-space:nowrap}.grid td.wrap{white-space:normal}footer{margin-top:22px;color:var(--muted);font-size:12px}
@media print{body{background:#fff}main{border:0;margin:0;max-width:none;padding:0}}
"""


ACTION_LABELS = {"agent_call": "Agent call / chat", "price_lock": "24-hour price lock", "reminder": "Reminder e-mail / SMS"}
VERDICT_LABELS = {
    "worked": "worked (p < 0.05)",
    "hurt": "hurt (p < 0.05)",
    "no_clear_effect": "no clear effect",
    "too_small": "hold-out too small to tell",
    "no_holdout": "no hold-out",
}


def _pts(x: Optional[float]) -> str:
    return "" if x is None else f"{100 * float(x):+.1f} pts"


def _money(x: Optional[float]) -> str:
    return "—" if x is None else f"${float(x):,.0f}"


def _winback_sections(p: dict[str, Any]) -> list[str]:
    e = escape
    out: list[str] = ["<h2>1 · Win-back plan: who to follow up, and how</h2>"]
    w = p.get("winback")
    if not w:
        out.append("<p>No win-back plan: it needs a dataset that passes the data check and an active booking-chance model.</p>")
    else:
        rows = "".join(
            f"<tr><td>{e(ACTION_LABELS.get(a, a))}</td><td class='num'>{_int(v['contacts'])} ({v['per_day']:,.0f}/day)</td>"
            f"<td class='num'>{_pct(v.get('avg_chance'))}</td><td class='num'>{v['expected_bookings']:,.0f}</td><td class='num'>{_money(v['expected_gain'])}</td></tr>"
            for a, v in (w.get("by_action") or {}).items()
        )
        out += [
            f"<p class='big'>{_int(w['candidates'])} attempts did not end in a booking; <b>{_int(w['contacts'])}</b> are worth a follow-up. "
            f"Expected: about <b>{w['expected_bookings']:,.0f} bookings won back</b> and <b>{_money(w['expected_gain'])}</b> profit after costs "
            f"(≈ {_money(w.get('expected_gain_per_month'))} a month).</p>",
            "<table class='grid'><tr><th>Follow-up</th><th>Attempts</th><th>Avg booking chance</th><th>Expected bookings</th><th>Expected gain</th></tr>" + rows + "</table>",
        ]
        top = w.get("top") or []
        if top:
            trs = "".join(
                f"<tr><td class='num'>#{t['idx']}</td><td>{e(str(t.get('route', '')))} · {e(str(t.get('market', '')))}</td>"
                f"<td class='num'>{_pct(t['chance'])}</td><td>{e(ACTION_LABELS.get(t['action'], t['action']))}</td><td class='wrap'>{e(str(t.get('reason', '')))}</td></tr>"
                for t in top
            )
            out.append("<p><b>Top of the list</b></p><table class='grid'><tr><th>Attempt</th><th>Route · market</th><th>Booking chance</th><th>Follow-up</th><th>Main reason</th></tr>" + trs + "</table>")
        a = w.get("assumptions") or {}
        if a:
            txt = "; ".join(
                f"{ACTION_LABELS.get(k, k)}: wins back {float(v['effectiveness']):.0%} of the buying intent ({e(str(v.get('source', 'assumption')))}), costs ${float(v['cost']):.2f}"
                for k, v in a.items()
            )
            out.append(f"<p class='meta'>Assumptions: {txt}. Value per booking {_money(w.get('booking_value'))}, margin {w.get('margin_pct', 0):.0f}%"
                       + (" (assumed; the export has no prices)" if w.get("value_source") == "assumption" else "") + ".</p>")
        if w.get("in_sample"):
            out.append("<p class='meta'>Booking chances are calculated on the data the model was trained on, so they are slightly optimistic.</p>")

    out.append("<h2>2 · Last measured campaign</h2>")
    c = p.get("campaign")
    if not c:
        out.append("<p>No campaign has recorded results yet.</p>")
    else:
        m = c.get("measured") or {}
        rows = "".join(
            f"<tr><td>{e(ACTION_LABELS.get(a, a))}</td><td class='num'>{_pct(v.get('contacted_rate'))} of {_int(v['contacted'])}</td>"
            f"<td class='num'>{_pct(v.get('holdout_rate'))} of {_int(v['holdout'])}</td><td class='num'>{_pts(v.get('uplift'))}</td>"
            f"<td>{e(VERDICT_LABELS.get(v.get('verdict', ''), v.get('verdict', '')))}</td></tr>"
            for a, v in (m.get("by_action") or {}).items()
        )
        out += [
            f"<p><b>{e(str(c.get('code', '')))}</b> {e(str(c.get('name', '')))}"
            + (" <span class='pill warn'>EXAMPLE — simulated results</span>" if c.get("is_demo") else "") + "</p>",
            "<table class='grid'><tr><th>Follow-up</th><th>Booked after contact</th><th>Booked in hold-out</th><th>Difference</th><th>Verdict</th></tr>" + rows + "</table>",
            f"<p>Incremental bookings ≈ {m.get('incremental_bookings', 0):,.0f}; incremental profit {_money(m.get('incremental_profit'))} after {_money(m.get('cost'))} of cost.</p>",
        ]
    return out


def render_report_html(p: dict[str, Any]) -> str:
    e = escape
    ds = p.get("dataset") or {}
    pat = p.get("pattern")
    br = p.get("brief") or {}
    fe = br.get("feasibility") or {}
    src = "Drafted by AI agent (numbers computed by code)" if p.get("source") == "ai" else "Rule-based draft (no AI model used; numbers computed by code)"
    parts: list[str] = [
        "<!DOCTYPE html><html lang='en'><head><meta charset='utf-8'>",
        f"<title>Weekly report {e(str(p.get('week', '')))} · {e(str(p.get('workspace', '')))}</title>",
        f"<style>{_CSS}</style></head><body><main>",
        f"<h1>Weekly win-back &amp; conversion report · {e(str(p.get('week', '')))}</h1>",
        f"<div class='meta'>{e(str(p.get('workspace', '')))} · generated {e(str(p.get('generated_at', '')))} by {e(str(p.get('created_by', '')))} · "
        f"<span class='pill'>{e(src)}</span></div>",
        f"<div class='meta'>Data: {e(str(ds.get('name', '')))} ({e(str(ds.get('period', '')))}) · {_int(ds.get('usable_rows'))} of {_int(ds.get('total_rows'))} attempts used · "
        f"overall booking rate {_pct(ds.get('rate'))}"
        + (" · <span class='pill bad'>SIMULATED DATA — not real bookings</span>" if ds.get("simulated") else "")
        + "</div>",
    ]

    parts += _winback_sections(p)

    parts.append("<h2>3 · Checkout pattern to verify</h2>")
    if pat:
        ci = pat.get("ci") or [None, None]
        parts += [
            f"<p class='big'><b>{e(pat['label'])}</b>: {_pct(pat['rate'])} of attempts ended in a booking, compared with "
            f"{_pct(pat['cmp_rate'])} for {e(pat['cmp_label'])}.</p>",
            "<table>",
            f"<tr><th>Attempts · bookings</th><td class='num'>{_int(pat['n'])} · {_int(pat['b'])}</td></tr>",
            f"<tr><th>95% range</th><td class='num'>{_pct(ci[0])} to {_pct(ci[1])}</td></tr>",
            f"<tr><th>Compared with</th><td class='num'>{e(pat['cmp_label'])}: {_int(pat['cmp_n'])} attempts, {_pct(pat['cmp_rate'])}</td></tr>",
            f"<tr><th>Difference</th><td class='num'>{100 * pat['diff']:+.1f} points · p {'< 0.001' if pat['p'] < 0.001 else '= ' + format(pat['p'], '.3f')}</td></tr>",
            f"<tr><th>Bookings at stake</th><td class='num'>≈ {_int(pat.get('at_stake'))} if this group matched its comparison group</td></tr>",
            "</table>",
            f"<p class='box'><b>Verify it yourself.</b> {e(pat.get('verify', ''))}</p>",
        ]
        cc = p.get("same_country_check")
        if cc:
            parts.append(
                f"<p><b>Same-country check.</b> If {e(str(cc.get('compared_with', '')))} came from the same countries as this group, "
                f"its booking rate would be {_pct(cc.get('cmp_rate_same_countries'))} (this group: {_pct(pat['rate'])}). "
                + ("The gap gets bigger, so it is not explained by where travelers come from." if cc.get("gap_widens") else "Part of the gap is explained by where travelers come from.")
                + "</p>"
            )
        mc = p.get("model_check")
        if mc and mc.get("drivers"):
            drv = "".join(
                f"<li>{e(str(d.get('label', '')))}: {'raises' if d.get('effect', 0) > 0 else 'lowers'} the score by {abs(float(d.get('effect', 0))):.3f}</li>"
                for d in mc["drivers"][:3]
            )
            parts.append(
                f"<p><b>Model check.</b> {_pct(mc.get('share_in_top_fifth'), 0)} of these attempts rank in the model's top fifth "
                f"(20% would be average). Main drivers compared with all attempts:</p><ul>{drv}</ul>"
            )
        parts.append("<p class='meta'>A gap is a correlation. The experiment below exists to test whether the change causes more bookings.</p>")
    else:
        parts.append("<p>No group of the minimum size books clearly less often than its comparison group this week.</p>")

    parts.append("<h2>4 · Checkout experiment to run</h2>")
    if br:
        guard = ", ".join(e(str(x)) for x in br.get("guardrail_metrics") or [])
        risks = "".join(f"<li>{e(str(x))}</li>" for x in br.get("risks") or [])
        parts += [
            "<table>",
            f"<tr><th>Why this pattern</th><td>{e(str(br.get('why_this_pattern', '')))}</td></tr>",
            f"<tr><th>Hypothesis</th><td>{e(str(br.get('hypothesis', '')))}</td></tr>",
            f"<tr><th>Change to test</th><td><b>{e(str(br.get('change_to_test', '')))}</b></td></tr>",
            f"<tr><th>Control</th><td>{e(str(br.get('control', '')))}</td></tr>",
            f"<tr><th>Target group</th><td>{e(str(br.get('target_filter', '')))}</td></tr>",
            f"<tr><th>Success metric</th><td>{e(str(br.get('primary_metric', '')))}</td></tr>",
            f"<tr><th>Guardrails</th><td>{guard}</td></tr>",
            f"<tr><th>Sample needed</th><td class='num'>{_int(fe.get('per_group'))} attempts per group to detect a {_pct(br.get('relative_lift'), 0)} relative lift "
            f"({_pct(pat['rate'] if pat else None)} → {_pct(fe.get('target_rate'))}), 5% significance, 80% power</td></tr>",
            f"<tr><th>Duration</th><td class='num'>{_int(fe.get('weeks'))} weeks at about {_int(fe.get('weekly_attempts'))} target attempts a week "
            f"(assumes the export covers {e(str(ds.get('weeks', '')))} weeks)</td></tr>",
            f"<tr><th>Decision rule</th><td>{e(str(br.get('decision_rule', '')))}</td></tr>",
            f"<tr><th>Risks</th><td><ul>{risks}</ul></td></tr>",
            f"<tr><th>Approval needed</th><td>{e(str(br.get('manager_question', '')))}</td></tr>",
            "</table>",
        ]

    gaps = p.get("other_gaps") or []
    if gaps:
        rows = "".join(
            f"<tr><td>{e(str(g['label']))}</td><td class='num'>{_pct(g['rate'])} vs {_pct(g['cmp_rate'])}</td><td class='num'>{_int(g['n'])}</td><td class='num'>≈ {_int(g.get('at_stake'))}</td></tr>"
            for g in gaps
        )
        parts.append(
            "<h2>5 · Other clear gaps this week</h2><table class='grid'><tr><th>Group</th><th>Rate vs comparison</th><th>Attempts</th><th>Bookings at stake</th></tr>"
            + rows + "</table>"
        )

    lvl = {"pass": "good", "info": "", "warning": "warn", "error": "bad"}
    checks = "".join(
        f"<tr><td><span class='pill {lvl.get(c['level'], '')}'>{e(c['level'])}</span></td><td><b>{e(c['title'])}</b><br>{e(c['detail'])}</td></tr>"
        for c in ds.get("checks") or []
    )
    parts.append(f"<h2>6 · Data check</h2><table>{checks}</table>")

    m = p.get("model")
    if m:
        parts.append(
            "<h2>7 · Booking-chance model</h2><table>"
            f"<tr><th>Active model</th><td>{e(str(m.get('name', '')))} ({e(str(m.get('version_tag', '')))})</td></tr>"
            f"<tr><th>Hold-out ROC-AUC</th><td class='num'>{float(m.get('roc_auc') or 0):.4f}</td></tr>"
            f"<tr><th>Top-fifth booking rate</th><td class='num'>{_pct(m.get('top20_booking_rate'))} (average {_pct(m.get('test_base_rate'))})</td></tr>"
            "</table>"
        )

    parts.append(
        "<footer>FlightPulse AI · All numbers are computed by code from the export above. Win-back rates are assumptions until a campaign measures them "
        "against its hold-out group. The AI agent drafts; the agency manager approves campaigns and checkout changes. Print this page or save it as PDF.</footer>"
        "</main></body></html>"
    )
    return "".join(parts)
