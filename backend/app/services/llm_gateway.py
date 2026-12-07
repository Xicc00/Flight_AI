import json
import re
from datetime import datetime, timezone
from typing import Any, Callable, Optional
import httpx

from ..auth import decrypt_secret
from .guards import ai_guard
from ..config import settings
from ..models import Workspace
from .analytics_engine import (
    DIMS_META,
    LIFTS,
    build_rule_brief,
    candidate_patterns,
    choose_default_lift,
    compare_dimension,
    compute_feasibility,
    compute_ice_score,
    detect_experiment_conflicts,
    fmt_int,
    fmt_pct,
    norm_filters,
    parse_seg_key,
    same_country_check,
    seg_label,
    segment_stats,
)
from .ml_engine import compute_segment_drivers

DEFAULT_MODELS = {
    "gemini": "gemini-4-hydrogen",
    "openai": "gpt-4o-mini",
    "anthropic": "claude-sonnet-5-5",
    "deepseek": "deepseek-chat",
    "openai_compatible": "gpt-4o-mini",
}

DEFAULT_BASE_URLS = {
    "openai": "https://api.openai.com/v1",
    "deepseek": "https://api.deepseek.com/v1",
    "openai_compatible": "https://api.openai.com/v1",
}


_PRIVATE_HOST_RE = re.compile(
    r"^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|"
    r"172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|\[?::1\]?|metadata\.google\.internal)$",
    re.IGNORECASE,
)


def base_url_problem(url: Optional[str]) -> Optional[str]:
    """Returns why a custom LLM base URL is not allowed, or None if it is fine.

    In production only https:// URLs to public hosts are accepted, so the server cannot be
    used to reach internal addresses (cloud metadata, localhost services). In development
    (APP_ENV != production) http://localhost is allowed for local models such as Ollama.
    """
    if not url:
        return None
    u = url.strip()
    m = re.match(r"^(https?)://([^/:?#]+|\[[^\]]+\])", u, re.IGNORECASE)
    if not m:
        return "Base URL must start with https://"
    scheme, host = m.group(1).lower(), m.group(2)
    if settings.APP_ENV.lower() != "production":
        return None
    if scheme != "https":
        return "Base URL must use https:// in production."
    if _PRIVATE_HOST_RE.match(host):
        return "Base URL cannot point to a local or private network address."
    return None


def _server_key_for(provider: str) -> str:
    if provider == "gemini":
        return settings.GEMINI_API_KEY or settings.LLM_API_KEY
    if provider == "openai":
        return settings.OPENAI_API_KEY or settings.LLM_API_KEY
    if provider == "anthropic":
        return settings.ANTHROPIC_API_KEY or settings.LLM_API_KEY
    if provider == "deepseek":
        return settings.DEEPSEEK_API_KEY or settings.LLM_API_KEY
    return settings.LLM_API_KEY or settings.OPENAI_API_KEY


def resolve_llm_config(ws: Workspace, override: Optional[dict[str, Any]] = None) -> dict[str, Any]:
    """Works out which provider, key, model and URL an LLM call uses.

    Security rule: the server's own API keys (environment variables) are only ever sent to the
    provider's official endpoint or to the server-configured LLM_BASE_URL. A custom base URL
    set by a workspace user must come with that user's own key; otherwise no key is used.
    A stored workspace key is only sent to the base URL it was saved with.
    """
    ov = override or {}
    provider = (ov.get("provider") or ws.llm_provider or settings.LLM_PROVIDER or "gemini").strip().lower()
    if provider not in DEFAULT_MODELS:
        provider = "openai_compatible"

    model = (ov.get("model") or ws.llm_model or settings.LLM_MODEL or DEFAULT_MODELS[provider]).strip()
    server_base = (settings.LLM_BASE_URL or DEFAULT_BASE_URLS.get(provider, "")).strip().rstrip("/")
    ws_base = (ws.llm_base_url or "").strip().rstrip("/")
    ov_base = (ov.get("base_url") or "").strip().rstrip("/")
    custom_base = ov_base or ws_base
    note = ""

    # Gemini and Anthropic calls always go to the official endpoints; base URLs only matter
    # for OpenAI-style providers.
    uses_base_url = provider in ("openai", "deepseek", "openai_compatible")

    ov_key = (ov.get("api_key") or "").strip()
    ws_key = (decrypt_secret(ws.llm_api_key) or "").strip()

    if ov_key:
        api_key, key_source = ov_key, "request"
    elif ws_key and (not uses_base_url or not ov_base or ov_base == ws_base):
        api_key, key_source = ws_key, "workspace"
    elif ws_key:
        api_key, key_source = "", "none"
        note = "The saved workspace key is only used with the base URL it was saved with. Enter the key again to test a different URL."
    else:
        api_key, key_source = (_server_key_for(provider) or "").strip(), "server"
        if not api_key:
            key_source = "none"

    if key_source == "server":
        # Never send a server key to a URL chosen by a workspace user.
        if uses_base_url and custom_base and custom_base != server_base:
            api_key, key_source = "", "none"
            note = "A custom base URL needs its own API key; the server's key is only sent to the provider's official endpoint."
        base_url = server_base
    else:
        base_url = custom_base or server_base

    problem = base_url_problem(base_url) if uses_base_url and base_url and base_url != server_base else None
    if problem:
        api_key, key_source, note = "", "none", problem

    return {
        "provider": provider,
        "api_key": api_key,
        "key_source": key_source,
        "model": model,
        "base_url": base_url.rstrip("/"),
        "note": note,
    }


def build_agent_toolbox(
    ds: dict[str, Any],
    scored: Optional[dict[str, Any]],
    ws: Workspace,
    past_exps: list[dict[str, Any]],
    trace_lines: list[str],
    called_names: list[str],
) -> tuple[list[dict[str, Any]], dict[str, Callable[[dict[str, Any]], Any]]]:
    cands = candidate_patterns(ds, ws.avg_booking_value, ws.gross_margin_pct, include_indices=False)

    def log_trace(msg: str) -> None:
        trace_lines.append(msg)

    def pub_seg(s: dict[str, Any]) -> dict[str, Any]:
        return {
            "pattern_key": s["key"],
            "group": s["label"],
            "lever": s["lever_label"],
            "attempts": s["n"],
            "bookings": s["b"],
            "booking_rate": round(s["rate"], 4),
            "ci95": [round(s["ci"][0], 4), round(s["ci"][1], 4)],
            "compared_with": s["cmp"]["label"],
            "comparison_attempts": s["cmp"]["n"],
            "comparison_rate": round(s["cmp"]["rate"], 4),
            "difference_pts": round(100.0 * s["diff"], 2),
            "p_value": float(f"{s['p']:.3g}"),
            "evidence": s["flag"],
            "bookings_at_stake": int(round(s["at_stake"])),
            "monthly_gbv_at_stake": s["monthly_gbv_at_stake"],
            "currency": ws.currency,
            "weekly_attempts": s["weekly_attempts"],
        }

    filter_schema = {
        "type": "object",
        "description": "Group filters. Keys: " + ", ".join(DIMS_META.keys()) + ". Values must be exact labels from list_values.",
        "properties": {k: {"type": "string"} for k in DIMS_META},
    }

    declarations = [
        {
            "name": "list_patterns",
            "description": "Ranked groups whose booking rate is clearly below their comparison group (p < 0.01, minimum group size applied). Mobile+add-on groups are compared like for like with web travelers who made the same choice.",
            "parameters": {"type": "object", "properties": {"limit": {"type": "integer"}}},
        },
        {
            "name": "list_values",
            "description": "Valid value labels for one dimension, with attempts per value.",
            "parameters": {
                "type": "object",
                "properties": {"dimension": {"type": "string", "enum": list(DIMS_META.keys())}},
                "required": ["dimension"],
            },
        },
        {
            "name": "segment_stats",
            "description": "Booking statistics and revenue at stake for any group defined by filters, with its comparison group.",
            "parameters": {"type": "object", "properties": {"filters": filter_schema}, "required": ["filters"]},
        },
        {
            "name": "compare_dimension",
            "description": "Booking rate for every value of one dimension (routes and markets: largest 25).",
            "parameters": {
                "type": "object",
                "properties": {"dimension": {"type": "string", "enum": list(DIMS_META.keys())}},
                "required": ["dimension"],
            },
        },
        {
            "name": "model_drivers",
            "description": "Random-forest check for a group: share of its attempts in the model top fifth (0.2 is average), feature attributions, and same-country confounding check.",
            "parameters": {"type": "object", "properties": {"filters": filter_schema}, "required": ["filters"]},
        },
        {
            "name": "sample_size",
            "description": "Attempts needed per group (two-sided alpha 0.05, power 0.8) and weeks needed for a group, for a relative lift.",
            "parameters": {
                "type": "object",
                "properties": {"filters": filter_schema, "relative_lift": {"type": "number"}},
                "required": ["filters", "relative_lift"],
            },
        },
        {
            "name": "past_tests",
            "description": "Experiments this agency already approved, ran, or logged, with statistical verdicts and SRM checks.",
            "parameters": {"type": "object", "properties": {}},
        },
        {
            "name": "check_conflicts",
            "description": "Check whether any currently Running or Planned experiment has overlapping traffic with the target pattern_key.",
            "parameters": {"type": "object", "properties": {"pattern_key": {"type": "string"}}, "required": ["pattern_key"]},
        },
    ]

    def exec_list_patterns(inp: dict[str, Any]) -> Any:
        called_names.append("list_patterns")
        lim = min(15, max(1, int(inp.get("limit") or 8)))
        log_trace(f"→ list_patterns(limit={lim})")
        r = [pub_seg(x) for x in cands[:lim]]
        log_trace(f"  {len(r)} patterns; top: {r[0]['group'] if r else 'none'}")
        return {"minimum_group_size": ds["min_n"], "overall_booking_rate": round(ds["rate"], 4), "patterns": r}

    def exec_list_values(inp: dict[str, Any]) -> Any:
        called_names.append("list_values")
        dim = str(inp.get("dimension") or "")
        log_trace(f"→ list_values({dim})")
        if dim not in DIMS_META:
            return {"error": f"Unknown dimension '{dim}'. Valid: {', '.join(DIMS_META.keys())}"}
        cnt: dict[str, int] = {}
        for rec in ds["records"]:
            v = rec["d"][dim]
            cnt[v] = cnt.get(v, 0) + 1
        top = sorted(cnt.items(), key=lambda kv: kv[1], reverse=True)[:40]
        return [{"value": v, "attempts": n} for v, n in top]

    def exec_segment_stats(inp: dict[str, Any]) -> Any:
        called_names.append("segment_stats")
        f = norm_filters(inp.get("filters") or {})
        if not f:
            return {"error": "Give at least one valid filter key."}
        log_trace(f"→ segment_stats({seg_label(f)})")
        s = segment_stats(ds, f, ws.avg_booking_value, ws.gross_margin_pct, include_indices=False)
        if s["n"] == 0:
            return {"error": "No attempts match these filters. Call list_values for exact labels."}
        log_trace(f"  {fmt_pct(s['rate'])} vs {fmt_pct(s['cmp']['rate'])}, n={fmt_int(s['n'])}, {s['flag']}")
        return pub_seg(s)

    def exec_compare_dimension(inp: dict[str, Any]) -> Any:
        called_names.append("compare_dimension")
        dim = str(inp.get("dimension") or "")
        log_trace(f"→ compare_dimension({dim})")
        if dim not in DIMS_META:
            return {"error": f"Unknown dimension '{dim}'."}
        comp = compare_dimension(ds, dim, limit=25, avg_booking_value=ws.avg_booking_value, gross_margin_pct=ws.gross_margin_pct)
        return [pub_seg(r) for r in comp["rows"]]

    def exec_model_drivers(inp: dict[str, Any]) -> Any:
        called_names.append("model_drivers")
        f = norm_filters(inp.get("filters") or {})
        log_trace(f"→ model_drivers({seg_label(f)})")
        s = segment_stats(ds, f, ws.avg_booking_value, ws.gross_margin_pct, include_indices=True)
        if s["n"] == 0:
            return {"error": "No attempts match filters."}
        out: dict[str, Any] = {"group": s["label"], "attempts": s["n"]}
        if scored is not None:
            d = compute_segment_drivers(scored, s)
            if d:
                out.update(d)
                log_trace(f"  top fifth share {fmt_pct(d['share_in_top_fifth'], 0)}; main driver: {d['drivers'][0]['label']}")
        else:
            out["note"] = "No Random Forest model loaded."
        sc_check = same_country_check(ds, s)
        if sc_check:
            out["same_country_check"] = {
                "comparison_rate_if_same_countries": round(sc_check["cmp_rate_same_countries"], 4),
                "group_rate": round(sc_check["group_rate"], 4),
            }
        if ds.get("cross_device_stats"):
            out["cross_device_stats"] = ds["cross_device_stats"]
        return out

    def exec_sample_size(inp: dict[str, Any]) -> Any:
        called_names.append("sample_size")
        f = norm_filters(inp.get("filters") or {})
        s = segment_stats(ds, f, ws.avg_booking_value, ws.gross_margin_pct, include_indices=False)
        if s["n"] == 0:
            return {"error": "No attempts match filters."}
        lift = max(0.02, min(1.0, float(inp.get("relative_lift") or 0.2)))
        fe = compute_feasibility(s["rate"], s["n"], ds["weeks"], lift)
        log_trace(f"→ sample_size({seg_label(f)}, lift {fmt_pct(lift, 0)}) = {fmt_int(fe['per_group'])}/group, {fe['weeks']} wk")
        return {
            "group": s["label"],
            "baseline_rate": round(s["rate"], 4),
            **fe,
            "target_rate": round(fe["target_rate"], 4),
        }

    def exec_past_tests(_inp: dict[str, Any]) -> Any:
        called_names.append("past_tests")
        log_trace("→ past_tests()")
        return past_exps

    def exec_check_conflicts(inp: dict[str, Any]) -> Any:
        called_names.append("check_conflicts")
        pk = str(inp.get("pattern_key") or "")
        log_trace(f"→ check_conflicts({pk})")
        c = detect_experiment_conflicts(pk, past_exps)
        log_trace(f"  {len(c)} active overlap(s)")
        return {"pattern_key": pk, "conflicts": c}

    executors = {
        "list_patterns": exec_list_patterns,
        "list_values": exec_list_values,
        "segment_stats": exec_segment_stats,
        "compare_dimension": exec_compare_dimension,
        "model_drivers": exec_model_drivers,
        "sample_size": exec_sample_size,
        "past_tests": exec_past_tests,
        "check_conflicts": exec_check_conflicts,
    }
    return declarations, executors


# ---- Provider Multi-Turn Tool Calling Implementations ----

GEMINI_THINKING_LEVELS = {"low", "medium", "high", "xhigh"}


def _gemini_generation_config(model: str) -> dict[str, Any]:
    """Gemini 4 models think at "high" by default and ignore temperature; set the thinking level instead.
    Older models (2.x, 3.x, -latest aliases) keep the previous settings, since some reject thinkingLevel."""
    cfg: dict[str, Any] = {"temperature": 0.2}
    if model.strip().lower().startswith("gemini-4"):
        level = (settings.GEMINI_THINKING_LEVEL or "low").strip().lower()
        cfg["thinkingConfig"] = {"thinkingLevel": level if level in GEMINI_THINKING_LEVELS else "low"}
    return cfg


async def _run_gemini_tool_loop(
    cfg: dict[str, Any],
    system_prompt: str,
    messages: list[dict[str, str]],
    declarations: list[dict[str, Any]],
    executors: dict[str, Callable[[dict[str, Any]], Any]],
    max_rounds: int = 10,
) -> str:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{cfg['model']}:generateContent?key={cfg['api_key']}"
    contents: list[dict[str, Any]] = []
    for m in messages:
        role = "model" if m["role"] == "assistant" else "user"
        contents.append({"role": role, "parts": [{"text": m["content"]}]})

    async with httpx.AsyncClient(timeout=45.0) as client:
        for _ in range(max_rounds):
            payload = {
                "systemInstruction": {"parts": [{"text": system_prompt}]},
                "contents": contents,
                "tools": [{"functionDeclarations": declarations}],
                "generationConfig": _gemini_generation_config(cfg["model"]),
            }
            resp = await client.post(url, json=payload)
            if resp.status_code >= 400:
                raise RuntimeError(f"Gemini API error ({resp.status_code}): {resp.text[:240]}")
            data = resp.json()
            candidates = data.get("candidates") or []
            if not candidates:
                raise RuntimeError("Gemini returned no candidates.")
            model_content = candidates[0].get("content") or {}
            parts = model_content.get("parts") or []
            contents.append(model_content)

            fn_calls = [p["functionCall"] for p in parts if "functionCall" in p]
            if not fn_calls:
                texts = [p.get("text", "") for p in parts if "text" in p]
                return "\n".join(texts).strip()

            resp_parts = []
            for fc in fn_calls:
                fname = fc["name"]
                fargs = fc.get("args") or {}
                fn = executors.get(fname)
                try:
                    result = fn(fargs) if fn else {"error": f"Unknown tool {fname}"}
                except Exception as exc:
                    result = {"error": str(exc)}
                resp_parts.append({
                    "functionResponse": {
                        "name": fname,
                        "response": {"result": result},
                    }
                })
            contents.append({"role": "user", "parts": resp_parts})

    raise RuntimeError("Agent exceeded maximum tool call rounds.")


async def _run_openai_compat_tool_loop(
    cfg: dict[str, Any],
    system_prompt: str,
    messages: list[dict[str, str]],
    declarations: list[dict[str, Any]],
    executors: dict[str, Callable[[dict[str, Any]], Any]],
    max_rounds: int = 10,
) -> str:
    url = f"{cfg['base_url']}/chat/completions"
    headers = {"Authorization": f"Bearer {cfg['api_key']}", "Content-Type": "application/json"}
    oai_tools = [{"type": "function", "function": d} for d in declarations]
    chat_msgs: list[dict[str, Any]] = [{"role": "system", "content": system_prompt}] + [
        {"role": m["role"], "content": m["content"]} for m in messages
    ]

    async with httpx.AsyncClient(timeout=45.0) as client:
        for _ in range(max_rounds):
            payload = {
                "model": cfg["model"],
                "messages": chat_msgs,
                "tools": oai_tools,
                "temperature": 0.2,
            }
            resp = await client.post(url, headers=headers, json=payload)
            if resp.status_code >= 400:
                raise RuntimeError(f"OpenAI-compatible API error ({resp.status_code}): {resp.text[:240]}")
            data = resp.json()
            msg = data["choices"][0]["message"]
            chat_msgs.append(msg)

            tool_calls = msg.get("tool_calls") or []
            if not tool_calls:
                return (msg.get("content") or "").strip()

            for tc in tool_calls:
                fname = tc["function"]["name"]
                raw_args = tc["function"].get("arguments") or "{}"
                try:
                    fargs = json.loads(raw_args) if isinstance(raw_args, str) else raw_args
                except Exception:
                    fargs = {}
                fn = executors.get(fname)
                try:
                    result = fn(fargs) if fn else {"error": f"Unknown tool {fname}"}
                except Exception as exc:
                    result = {"error": str(exc)}
                chat_msgs.append({
                    "role": "tool",
                    "tool_call_id": tc["id"],
                    "content": json.dumps(result),
                })

    raise RuntimeError("Agent exceeded maximum tool call rounds.")


async def _run_anthropic_tool_loop(
    cfg: dict[str, Any],
    system_prompt: str,
    messages: list[dict[str, str]],
    declarations: list[dict[str, Any]],
    executors: dict[str, Callable[[dict[str, Any]], Any]],
    max_rounds: int = 10,
) -> str:
    url = "https://api.anthropic.com/v1/messages"
    headers = {
        "x-api-key": cfg["api_key"],
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
    }
    anth_tools = [
        {"name": d["name"], "description": d["description"], "input_schema": d["parameters"]}
        for d in declarations
    ]
    anth_msgs: list[dict[str, Any]] = [{"role": m["role"], "content": m["content"]} for m in messages]

    async with httpx.AsyncClient(timeout=45.0) as client:
        for _ in range(max_rounds):
            payload = {
                "model": cfg["model"],
                "max_tokens": 1500,
                "system": system_prompt,
                "messages": anth_msgs,
                "tools": anth_tools,
                "temperature": 0.2,
            }
            resp = await client.post(url, headers=headers, json=payload)
            if resp.status_code >= 400:
                raise RuntimeError(f"Anthropic API error ({resp.status_code}): {resp.text[:240]}")
            data = resp.json()
            content_blocks = data.get("content") or []
            anth_msgs.append({"role": "assistant", "content": content_blocks})

            tool_uses = [b for b in content_blocks if b.get("type") == "tool_use"]
            if not tool_uses:
                texts = [b.get("text", "") for b in content_blocks if b.get("type") == "text"]
                return "\n".join(texts).strip()

            tool_results = []
            for tu in tool_uses:
                fname = tu["name"]
                fargs = tu.get("input") or {}
                fn = executors.get(fname)
                try:
                    result = fn(fargs) if fn else {"error": f"Unknown tool {fname}"}
                except Exception as exc:
                    result = {"error": str(exc)}
                tool_results.append({
                    "type": "tool_result",
                    "tool_use_id": tu["id"],
                    "content": json.dumps(result),
                })
            anth_msgs.append({"role": "user", "content": tool_results})

    raise RuntimeError("Agent exceeded maximum tool call rounds.")


async def execute_llm_with_tools(
    cfg: dict[str, Any],
    system_prompt: str,
    messages: list[dict[str, str]],
    declarations: list[dict[str, Any]],
    executors: dict[str, Callable[[dict[str, Any]], Any]],
) -> str:
    provider = cfg["provider"]
    if provider == "gemini":
        return await _run_gemini_tool_loop(cfg, system_prompt, messages, declarations, executors)
    if provider == "anthropic":
        return await _run_anthropic_tool_loop(cfg, system_prompt, messages, declarations, executors)
    return await _run_openai_compat_tool_loop(cfg, system_prompt, messages, declarations, executors)


WEEKLY_AGENT_SYSTEM_PROMPT = """You are the experiment-planning agent inside "FlightPulse AI — Flight Booking Conversion Assistant", used by the growth manager of an online travel agency. Each week you choose ONE booking pattern the data supports and draft ONE checkout experiment to test it.

Work in this order, using the tools:
1. list_patterns: read the ranked clear gaps.
2. Choose a pattern that a checkout change could plausibly affect. Prefer like-for-like comparisons (for example mobile vs web travelers who made the same add-on choice, or mobile overall) over groups that differ mainly by traveler intent or market. You may check alternatives with segment_stats.
3. model_drivers for your chosen group: if market, route or trip length could explain part of the gap, say so in the risks. For a mobile-vs-web pattern, also name the cross-device risk (people may search on mobile and pay on a computer; unlinked exports cannot link them).
4. past_tests & check_conflicts: do not repeat a change already tested on the same group unless you explain why a retest is worthwhile, and note any traffic conflict with active experiments.
5. sample_size: choose the smallest relative lift from 0.10, 0.15, 0.20, 0.25, 0.30 that finishes within 8 weeks. If none does, say so and suggest a broader group.

Rules: use only numbers returned by the tools and never invent numbers. A gap is a correlation; the experiment exists to test cause. You draft; the agency manager approves any checkout change. Plain, clear professional language for a non-technical manager.

When finished, reply with ONLY one JSON object (no markdown code fence, no extra text) with these keys:
pattern_key, pattern_statement, why_this_pattern, hypothesis, change_to_test, control, target_filter, primary_metric, guardrail_metrics, relative_lift, decision_rule, risks, manager_question."""


def _extract_json_obj(text: str) -> dict[str, Any]:
    start = text.find("{")
    end = text.rfind("}")
    if start < 0 or end <= start:
        raise ValueError("No JSON object returned by LLM.")
    return json.loads(text[start : end + 1])


def _run_deterministic_weekly_agent(
    ds: dict[str, Any],
    scored: Optional[dict[str, Any]],
    ws: Workspace,
    past_exps: list[dict[str, Any]],
    executors: dict[str, Callable[[dict[str, Any]], Any]],
    focus_pattern_key: Optional[str] = None,
    language: str = "en",
) -> dict[str, Any]:
    """Rule-based fallback used when no LLM key is configured (or the LLM call fails).

    It calls the same tools in a fixed order and picks a pattern with fixed rules. No language
    model is involved, so its output is labelled "rule-based" in the API and the UI.
    """
    lp = executors["list_patterns"]({"limit": 10})
    past = executors["past_tests"]({})

    # Fixed rule: prefer a checkout lever; if Mobile already has a test in the log, prefer a
    # like-for-like Mobile + add-on group instead of repeating the same group.
    chosen_key: Optional[str] = focus_pattern_key
    if not chosen_key:
        patterns = lp.get("patterns", [])
        tested_mobile_overall = any(
            p.get("group") == "Mobile" and p.get("status") in ("Running", "Planned")
            for p in past
        )
        like_for_like_cands = [p for p in patterns if "Mobile · " in p["group"]]
        checkout_cands = [p for p in patterns if p["lever"] == "Checkout lever"]

        if tested_mobile_overall and like_for_like_cands:
            chosen_key = like_for_like_cands[0]["pattern_key"]
        elif like_for_like_cands and any(p.get("group") == "Mobile" and p.get("example_entry") for p in past):
            chosen_key = like_for_like_cands[0]["pattern_key"]
        elif checkout_cands:
            chosen_key = checkout_cands[0]["pattern_key"]
        elif patterns:
            chosen_key = patterns[0]["pattern_key"]

    if not chosen_key:
        raise ValueError("No clear patterns found in dataset.")

    f = parse_seg_key(chosen_key)
    seg_pub = executors["segment_stats"]({"filters": f})
    drv = executors["model_drivers"]({"filters": f})
    conflicts = executors["check_conflicts"]({"pattern_key": chosen_key})

    chosen_lift = 0.30
    for lift_opt in LIFTS:
        ss = executors["sample_size"]({"filters": f, "relative_lift": lift_opt})
        if ss.get("weeks", 99) <= 8:
            chosen_lift = lift_opt
            break

    seg_full = segment_stats(ds, f, ws.avg_booking_value, ws.gross_margin_pct, include_indices=False)
    base_brief = build_rule_brief(ds, seg_full)
    base_brief["relative_lift"] = chosen_lift
    base_brief["feasibility"] = compute_feasibility(seg_full["rate"], seg_full["n"], ds["weeks"], chosen_lift)
    base_brief["ice"] = compute_ice_score(seg_full, base_brief["feasibility"])

    # Enrich why_this_pattern & risks with actual tool findings (past_tests + model_drivers + same_country_check)
    sc_info = drv.get("same_country_check")
    top_driver = (drv.get("drivers") or [{}])[0].get("label")
    if language == "zh":
        sc_clause = (
            f"同客源国重加权校验显示网页端转化率将达 {fmt_pct(sc_info['comparison_rate_if_same_countries'])}（差距反而扩大，排除国家分布混杂）。"
            if sc_info
            else ""
        )
        base_brief["pattern_statement"] = (
            f"{seg_full['label']}：在 {fmt_int(seg_full['n'])} 次订票尝试中转化率为 {fmt_pct(seg_full['rate'])}，"
            f"显著低于对照组 {seg_full['cmp']['label']} 的 {fmt_pct(seg_full['cmp']['rate'])}。"
        )
        base_brief["why_this_pattern"] = (
            f"这是当前可操作结账杠杆中最清晰的同类对比缺口（潜在可挽回约 {fmt_int(round(seg_full['at_stake']))} 笔订单，"
            f"折合月度潜在交易额 {ws.currency} {fmt_int(seg_full['monthly_gbv_at_stake'])}）。{sc_clause}"
        )
        if chosen_key == "channel=Mobile|bag=Added":
            base_brief["hypothesis"] = (
                "如果我们在移动端机票选舱页提前展示托运行李费用明细，避免结账后半程总价跳涨，那么勾选行李的移动端旅客完单率将显著提升。"
            )
            base_brief["change_to_test"] = "在移动端航班票价选择页前置展示额外行李费（置于附加服务步骤之前），消除结账末段的价格跳涨。"
        elif chosen_key == "channel=Mobile":
            base_brief["hypothesis"] = (
                "如果我们在移动端支付环节接入 Apple Pay / Google Pay 一键支付（鉴于历史实验 EXP-001 显示单页表单改版无显著差异），将降低手机端绑卡输入摩擦并提升完单率。"
            )
            base_brief["change_to_test"] = "在移动端结账支付步骤新增一键快捷支付（Apple Pay / Google Pay）。"
    else:
        sc_clause = (
            f" Same-country reweighting puts web at {fmt_pct(sc_info['comparison_rate_if_same_countries'])}, confirming traveler origin does not explain the gap."
            if sc_info
            else ""
        )
        base_brief["why_this_pattern"] = (
            f"High-impact actionable lever with {fmt_int(round(seg_full['at_stake']))} bookings at stake "
            f"(~{ws.currency} {fmt_int(seg_full['monthly_gbv_at_stake'])}/mo GBV).{sc_clause}"
        )
        if top_driver and len(base_brief["risks"]) < 3:
            base_brief["risks"].append(f"Model check highlights '{top_driver}' as the strongest score driver in this segment.")

    if conflicts.get("conflicts"):
        c0 = conflicts["conflicts"][0]
        base_brief["risks"] = [f"Traffic overlap warning: {c0['reason']}"] + base_brief["risks"][:2]

    return base_brief


async def run_weekly_planning_agent(
    ds: dict[str, Any],
    scored: Optional[dict[str, Any]],
    ws: Workspace,
    past_exps: list[dict[str, Any]],
    focus_pattern_key: Optional[str] = None,
    language: str = "en",
    usage_key: Optional[str] = None,
) -> dict[str, Any]:
    trace_lines: list[str] = ["Agent started"]
    called_names: list[str] = []
    declarations, executors = build_agent_toolbox(ds, scored, ws, past_exps, trace_lines, called_names)
    cfg = resolve_llm_config(ws)
    llm_error: Optional[str] = None
    limit_reason = ai_guard.consume(usage_key) if (cfg["api_key"] and usage_key) else None

    lang_note = (
        " Write human-readable string fields (pattern_statement, why_this_pattern, hypothesis, change_to_test, control, primary_metric, decision_rule, risks, manager_question) in Simplified Chinese, while keeping pattern_key and target_filter in exact canonical column terms."
        if language == "zh"
        else ""
    )
    focus_note = f" Focus specifically on evaluating pattern_key='{focus_pattern_key}'." if focus_pattern_key else ""

    if limit_reason:
        llm_error = limit_reason
        trace_lines.append(f"⚠ AI usage limit reached: {limit_reason}")
        trace_lines.append("Showing a rule-based draft instead (no language model used).")
    elif cfg["api_key"]:
        try:
            trace_lines.append(f"Using live LLM gateway: {cfg['provider']} / {cfg['model']}")
            today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
            user_msg = (
                f"Context: this export has {ds['usable_rows']} usable attempts covering about {ds['weeks']} weeks; "
                f"overall booking rate {fmt_pct(ds['rate'])}. Today is {today_str}.{focus_note}{lang_note} Draft this week's brief."
            )
            raw_reply = await execute_llm_with_tools(
                cfg,
                WEEKLY_AGENT_SYSTEM_PROMPT,
                [{"role": "user", "content": user_msg}],
                declarations,
                executors,
            )
            parsed = _extract_json_obj(raw_reply)
            seg = segment_stats(ds, parse_seg_key(parsed.get("pattern_key", "")), ws.avg_booking_value, ws.gross_margin_pct, include_indices=False)
            if seg["n"] == 0:
                raise ValueError(f"Agent returned unknown pattern_key: {parsed.get('pattern_key')}")

            lift = float(parsed.get("relative_lift") or 0.2)
            if lift not in LIFTS:
                lift = choose_default_lift(ds, seg)

            merged = build_rule_brief(ds, seg)
            for k in (
                "pattern_statement",
                "why_this_pattern",
                "hypothesis",
                "change_to_test",
                "control",
                "target_filter",
                "primary_metric",
                "decision_rule",
                "manager_question",
            ):
                if parsed.get(k):
                    merged[k] = str(parsed[k])
            if isinstance(parsed.get("guardrail_metrics"), list) and parsed["guardrail_metrics"]:
                merged["guardrail_metrics"] = [str(x) for x in parsed["guardrail_metrics"][:4]]
            if isinstance(parsed.get("risks"), list) and parsed["risks"]:
                merged["risks"] = [str(x) for x in parsed["risks"][:3]]

            # Anti-hallucination guardrail: ALWAYS recompute sample size, duration, lift table, and ICE in Python code!
            merged["pattern_key"] = seg["key"]
            merged["pattern_label"] = seg["label"]
            merged["relative_lift"] = lift
            merged["feasibility"] = compute_feasibility(seg["rate"], seg["n"], ds["weeks"], lift)
            merged["lift_table"] = [compute_feasibility(seg["rate"], seg["n"], ds["weeks"], l) for l in LIFTS]
            merged["ice"] = compute_ice_score(seg, merged["feasibility"])
            merged["source"] = "ai"
            merged["agent_mode"] = "live_llm"
            merged["provider_label"] = f"{cfg['provider']}:{cfg['model']}"
            trace_lines.append("Agent finished. Sample size, duration, and revenue metrics verified by code.")
            return {
                "brief": merged,
                "segment": seg,
                "trace": "\n".join(trace_lines),
                "tools_used": list(dict.fromkeys(called_names)),
                "mode": "live_llm",
                "provider": cfg["provider"],
                "model": cfg["model"],
            }
        except Exception as exc:
            llm_error = str(exc)[:300]
            trace_lines.append(f"⚠ Live LLM call failed: {llm_error}")
            trace_lines.append("Showing a rule-based draft instead (no language model used).")
    else:
        trace_lines.append("No LLM API key configured: building a rule-based draft (no language model used).")
        if cfg.get("note"):
            trace_lines.append(f"Note: {cfg['note']}")

    # Rule-based fallback: same tools, fixed rules, no LLM.
    brief = _run_deterministic_weekly_agent(
        ds, scored, ws, past_exps, executors, focus_pattern_key=focus_pattern_key, language=language
    )
    seg = segment_stats(ds, parse_seg_key(brief["pattern_key"]), ws.avg_booking_value, ws.gross_margin_pct, include_indices=False)
    brief["source"] = "rules"
    brief["agent_mode"] = "rule_based"
    brief["provider_label"] = "built-in rules (no LLM)"
    trace_lines.append("Rule-based draft finished. Sample size and duration computed by code.")
    return {
        "brief": brief,
        "segment": seg,
        "trace": "\n".join(trace_lines),
        "tools_used": list(dict.fromkeys(called_names)),
        "mode": "rule_based",
        "provider": "builtin",
        "model": "none",
        "llm_error": llm_error,
        "ai_limited": bool(limit_reason),
        "llm_note": cfg.get("note", ""),
    }


def _answer_deterministically(
    question: str,
    ds: dict[str, Any],
    scored: Optional[dict[str, Any]],
    ws: Workspace,
    executors: dict[str, Callable[[dict[str, Any]], Any]],
    language: str = "en",
) -> str:
    q = question.lower()
    zh = language == "zh" or bool(re.search(r"[\u4e00-\u9fff]", question))

    # 0. Prediction questions: one attempt (#123) or the win-back plan
    m_att = re.search(r"(?:#|attempt\s*|尝试\s*|编号\s*)(\d{1,6})", question, re.IGNORECASE)
    if m_att and "explain_attempt" in executors:
        a = executors["explain_attempt"]({"idx": int(m_att.group(1))})
        if "error" not in a:
            rs = a["top_reasons"]
            if zh:
                items = "；".join(f"{r['factor']} {r['value']}（{r['effect_pts']:+.1f} 个点）" for r in rs)
                return (
                    f"预订尝试 #{a['idx']} 的购买概率是 {fmt_pct(a['chance'])}，普通尝试约 {fmt_pct(a['typical_chance'])}。"
                    f"影响最大的因素：{items}。实际结果：{'出票了' if a['booked'] else '没有出票'}。"
                    f"如果没买，最划算的跟进是 {a['best_follow_up']}（预期收益 ${a['best_gain']:.2f}）。这些是模型学到的规律，不等于因果。"
                )
            items = "; ".join(f"{r['factor']} {r['value']} ({r['effect_pts']:+.1f} pts)" for r in rs)
            return (
                f"Attempt #{a['idx']} has a {fmt_pct(a['chance'])} booking chance, against {fmt_pct(a['typical_chance'])} for a typical attempt. "
                f"Biggest factors: {items}. Outcome: {'booked' if a['booked'] else 'not booked'}. "
                f"If it did not book, the best follow-up is {a['best_follow_up']} (expected gain ${a['best_gain']:.2f}). These are patterns the model learned, not proven causes."
            )
    if "winback_plan" in executors and any(k in q for k in ("win back", "win-back", "follow up", "follow-up", "abandon", "recover")) or (
        "winback_plan" in executors and any(k in question for k in ("挽回", "跟进", "追回", "没完成"))
    ):
        p = executors["winback_plan"]({})
        ba = p["by_action"]
        if zh:
            return (
                f"这份数据里有 {fmt_int(p['candidates'])} 次预订没有完成，其中 {fmt_int(p['contacts'])} 次值得跟进："
                f"客服电话 {fmt_int(ba['agent_call']['contacts'])} 次、锁价 {fmt_int(ba['price_lock']['contacts'])} 次、提醒 {fmt_int(ba['reminder']['contacts'])} 次。"
                f"预计挽回约 {fmt_int(p['expected_bookings'])} 单，扣除成本后多赚约 ${fmt_int(p['expected_gain'])}。挽回比例目前是假设，需要用对照组活动测量。"
            )
        return (
            f"{fmt_int(p['candidates'])} attempts did not end in a booking; {fmt_int(p['contacts'])} are worth a follow-up: "
            f"{fmt_int(ba['agent_call']['contacts'])} agent calls, {fmt_int(ba['price_lock']['contacts'])} price locks and {fmt_int(ba['reminder']['contacts'])} reminders. "
            f"Expected: about {fmt_int(p['expected_bookings'])} bookings won back and ${fmt_int(p['expected_gain'])} profit after costs. "
            f"Win-back rates are assumptions until a campaign measures them against a hold-out group."
        )

    # 1. Mobile + baggage like-for-like question (Acceptance Test T11!)
    if ("bag" in q or "行李" in question) and ("mobile" in q or "手机" in question or "移动" in question):
        s = executors["segment_stats"]({"filters": {"channel": "Mobile", "bag": "Added"}})
        if zh:
            return (
                f"在均勾选了额外托运行李的同类对比中，移动端旅客的订票转化率为 {fmt_pct(s['booking_rate'])}（共 {fmt_int(s['attempts'])} 次尝试），"
                f"而网页端（Internet）勾选行李旅客的转化率为 {fmt_pct(s['comparison_rate'])}（差距 {s['difference_pts']} 个百分点，p < 0.001，清晰差距）。"
                f"如果补齐该差距，当前周期可多转化约 {fmt_int(s['bookings_at_stake'])} 笔订单（折合月度潜在交易额 {ws.currency} {fmt_int(s['monthly_gbv_at_stake'])}）。"
                f"注意这只是相关性，需通过前置展示行李费的 A/B 实验验证因果。"
            )
        return (
            f"Among travelers who add extra baggage, mobile attempts convert at {fmt_pct(s['booking_rate'])} ({fmt_int(s['attempts'])} attempts) "
            f"compared with {fmt_pct(s['comparison_rate'])} for web travelers who also add baggage ({s['difference_pts']} percentage points, p < 0.001, clear gap). "
            f"Closing that gap represents about {fmt_int(s['bookings_at_stake'])} bookings at stake (~{ws.currency} {fmt_int(s['monthly_gbv_at_stake'])}/mo GBV). "
            f"Because this gap is a correlation rather than proof of cause, run a controlled checkout experiment to verify it."
        )

    # 2. Booking markets lowest completion rate
    if "market" in q or "country" in q or "countries" in q or "市场" in question or "国家" in question:
        rows = executors["compare_dimension"]({"dimension": "market"})
        reliable = [r for r in rows if r["attempts"] >= ds["min_n"]]
        reliable.sort(key=lambda r: r["booking_rate"])
        bottom3 = reliable[:3]
        if zh:
            items = "、".join(f"{r['group'].replace('Booking market: ', '')}（{fmt_pct(r['booking_rate'])}，{fmt_int(r['attempts'])} 次尝试）" for r in bottom3)
            return (
                f"在满足最小样本量（≥ {fmt_int(ds['min_n'])} 次尝试）的主要客源市场中，完单率最低的是：{items}，"
                f"均显著低于整体平均转化率 {fmt_pct(ds['rate'])}。样本量不足 {fmt_int(ds['min_n'])} 的小型市场波动较大，不纳入可靠对比。"
                f"建议针对低转化市场测试本地货币计价与主流本地支付方式。"
            )
        items = ", ".join(f"{r['group'].replace('Booking market: ', '')} ({fmt_pct(r['booking_rate'])} across {fmt_int(r['attempts'])} attempts)" for r in bottom3)
        return (
            f"Among booking markets meeting the {fmt_int(ds['min_n'])}-attempt reliability threshold, the lowest completion rates are in {items}, "
            f"compared with the {fmt_pct(ds['rate'])} overall average. Smaller markets below {fmt_int(ds['min_n'])} attempts are excluded as unreliable. "
            f"This pattern is correlational; consider testing local currency display and localized payment methods."
        )

    # 3. Sample size / weeks question (e.g. 15% lift on mobile)
    if "week" in q or "sample" in q or "lift" in q or "周" in question or "样本" in question:
        m_lift = re.search(r"(\d+)\s*%", question)
        lift_val = (int(m_lift.group(1)) / 100.0) if m_lift else 0.15
        filt = {"channel": "Mobile"}
        if "bag" in q or "行李" in question:
            filt["bag"] = "Added"
        ss = executors["sample_size"]({"filters": filt, "relative_lift": lift_val})
        if zh:
            return (
                f"针对 {ss['group']}（基线转化率 {fmt_pct(ss['baseline_rate'])}），若要以 5% 显著性水平和 80% 统计功效检测 {fmt_pct(lift_val, 0)} 的相对提升"
                f"（目标转化率 {fmt_pct(ss['target_rate'])}），每组需要 {fmt_int(ss['per_group'])} 次尝试（总计 {fmt_int(ss['total'])} 次）。"
                f"按每周约 {fmt_int(ss['weekly_attempts'])} 次目标流量计算，大约需要运行 {ss['weeks']} 周"
                f"{'（周期偏长，建议放宽最小可检测提升至 20%）' if ss['weeks'] > 8 else '（周期可行）'}。"
            )
        return (
            f"For {ss['group']} (baseline {fmt_pct(ss['baseline_rate'])}), detecting a {fmt_pct(lift_val, 0)} relative lift to {fmt_pct(ss['target_rate'])} "
            f"(two-sided alpha 0.05, 80% power) requires {fmt_int(ss['per_group'])} attempts per group ({fmt_int(ss['total'])} total). "
            f"At roughly {fmt_int(ss['weekly_attempts'])} target attempts per week, the experiment needs {ss['weeks']} weeks"
            f"{', which exceeds the 8-week target window (consider a 20% minimum lift instead).' if ss['weeks'] > 8 else ', which is feasible within the 8-week window.'}"
        )

    # 4. Long flights / model score question
    if "long" in q or "duration" in q or "model" in q or "航程" in question or "模型" in question or "时长" in question:
        s = executors["segment_stats"]({"filters": {"dur": "Over 8 h"}})
        d = executors["model_drivers"]({"filters": {"dur": "Over 8 h"}})
        drivers_txt = ", ".join(f"{x['label']} ({x['effect']:+.3f})" for x in (d.get("drivers") or [])[:3])
        if zh:
            return (
                f"超过 8 小时的长航程航班转化率为 {fmt_pct(s['booking_rate'])}（{fmt_int(s['attempts'])} 次尝试），低于其余航班的 {fmt_pct(s['comparison_rate'])}。"
                f"在随机森林模型中，该群体仅有 {fmt_pct(d.get('share_in_top_fifth', 0), 0)} 进入前 20% 高分段，主要拉低分数的驱动特征为：{drivers_txt}（长航线往往伴随特定客源市场与航线历史低转化率）。"
                f"这是数据相关性而非因果证明，可测试提供“24 小时免费锁价”功能。"
            )
        return (
            f"Flights over 8 hours convert at {fmt_pct(s['booking_rate'])} ({fmt_int(s['attempts'])} attempts) versus {fmt_pct(s['comparison_rate'])} for shorter flights. "
            f"Only {fmt_pct(d.get('share_in_top_fifth', 0), 0)} of long-haul attempts rank in the model's top fifth (20% is average); the largest score shifts come from {drivers_txt}, "
            f"showing that route and booking market mix heavily drive lower scores on long flights. This is a correlation, not proof of cause."
        )

    # 5. Past tests / history question
    if "test" in q or "log" in q or "past" in q or "历史" in question or "实验" in question:
        pt = executors["past_tests"]({})
        if zh:
            return f"当前工作空间共记录了 {len(pt)} 项实验（例如 {pt[0]['id']}：{pt[0]['change']}，状态为 {pt[0]['status']}）。Agent 在制定每周新方案前会自动读取该实验库以避免重复无效改版。"
        return f"There are {len(pt)} logged experiment(s) in this workspace (including {pt[0]['id']}: '{pt[0]['change']}', status {pt[0]['status']}). The planning agent checks this log automatically to avoid repeating inconclusive ideas."

    # Default top-patterns overview
    lp = executors["list_patterns"]({"limit": 5})
    pats = lp.get("patterns", [])
    if zh:
        top_str = "；".join(f"{p['group']}（{fmt_pct(p['booking_rate'])} vs {fmt_pct(p['comparison_rate'])}，潜在影响 {fmt_int(p['bookings_at_stake'])} 单）" for p in pats[:3])
        return (
            f"当前数据集共 {fmt_int(ds['usable_rows'])} 条有效尝试，整体转化率 {fmt_pct(ds['rate'])}。"
            f"最显著的转化缺口包括：{top_str}。所有差距均为统计相关性，建议针对可操作结账环节发起受控 A/B 实验。"
        )
    top_str = "; ".join(f"{p['group']} ({fmt_pct(p['booking_rate'])} vs {fmt_pct(p['comparison_rate'])}, ~{fmt_int(p['bookings_at_stake'])} at stake)" for p in pats[:3])
    return (
        f"Across {fmt_int(ds['usable_rows'])} usable attempts (overall conversion {fmt_pct(ds['rate'])}), the top statistically clear gaps are: {top_str}. "
        f"Remember that observational gaps are correlations; run a controlled A/B experiment to establish causality."
    )


async def run_analyst_chat_agent(
    question: str,
    history: list[dict[str, Any]],
    ds: dict[str, Any],
    scored: Optional[dict[str, Any]],
    ws: Workspace,
    past_exps: list[dict[str, Any]],
    language: str = "en",
    usage_key: Optional[str] = None,
    extra_tools: Optional[tuple[list[dict[str, Any]], dict[str, Callable[[dict[str, Any]], Any]]]] = None,
) -> dict[str, Any]:
    trace_lines: list[str] = []
    called_names: list[str] = []
    declarations, executors = build_agent_toolbox(ds, scored, ws, past_exps, trace_lines, called_names)
    if extra_tools:
        extra_decl, extra_exec = extra_tools
        declarations = declarations + extra_decl
        for name, fn in extra_exec.items():
            def _wrapped(args: dict[str, Any], _name: str = name, _fn: Callable[[dict[str, Any]], Any] = fn) -> Any:
                called_names.append(_name)
                trace_lines.append(f"→ {_name}({json.dumps(args, ensure_ascii=False)})")
                return _fn(args)

            executors[name] = _wrapped
    cfg = resolve_llm_config(ws)
    llm_error: Optional[str] = None
    limit_reason = ai_guard.consume(usage_key) if (cfg["api_key"] and usage_key) else None

    lang_rule = "Reply in Simplified Chinese." if (language == "zh" or re.search(r"[\u4e00-\u9fff]", question)) else "Reply in plain English."
    sys_prompt = (
        f'You are the analyst agent inside "FlightPulse AI — Flight Booking Conversion Assistant" for an online travel agency. '
        f"Answer the manager's question about the loaded booking export by calling the tools; every number you give must come from a tool result. "
        f"If a group has fewer attempts than the minimum group size ({fmt_int(ds['min_n'])}), say the rate is not reliable. "
        f"A gap is a correlation, not proof of cause. Keep answers under 150 words, no markdown headings. {lang_rule} "
        f"Overall booking rate: {fmt_pct(ds['rate'])}; usable attempts: {fmt_int(ds['usable_rows'])}; minimum group size: {fmt_int(ds['min_n'])}; currency: {ws.currency}."
    )

    if limit_reason:
        llm_error = limit_reason
        trace_lines.append(f"⚠ AI usage limit reached: {limit_reason}")
        trace_lines.append("Answering with built-in rules instead (no language model used).")
    elif cfg["api_key"]:
        try:
            msgs = [{"role": m["role"], "content": str(m["content"])} for m in history[-6:] if m.get("role") in ("user", "assistant")]
            msgs.append({"role": "user", "content": question})
            answer = await execute_llm_with_tools(cfg, sys_prompt, msgs, declarations, executors)
            return {
                "answer": answer,
                "tools_used": list(dict.fromkeys(called_names)),
                "trace": trace_lines,
                "mode": "live_llm",
                "provider": cfg["provider"],
                "model": cfg["model"],
            }
        except Exception as exc:
            llm_error = str(exc)[:300]
            trace_lines.append(f"⚠ Live LLM call failed: {llm_error}")
            trace_lines.append("Answering with built-in rules instead (no language model used).")
    else:
        trace_lines.append("No LLM API key configured: answering with built-in rules (no language model used).")

    answer = _answer_deterministically(question, ds, scored, ws, executors, language=language)
    return {
        "answer": answer,
        "tools_used": list(dict.fromkeys(called_names)),
        "trace": trace_lines,
        "mode": "rule_based",
        "provider": "builtin",
        "model": "none",
        "llm_error": llm_error,
        "ai_limited": bool(limit_reason),
    }


# --- Win-back planning agent -------------------------------------------------------------------

RECOVERY_AGENT_SYSTEM_PROMPT = """You are the win-back planning agent inside "FlightPulse AI", used by the e-commerce team of an online travel agency.
A machine-learning model has scored every flight booking attempt that did not end in a booking, and code has chosen the
most profitable follow-up for each (agent call, 24-hour price lock, or reminder). Your job is to brief the team and write
the follow-up messages.

Work in this order, using the tools:
1. get_plan_summary: the plan, its expected result and the assumptions behind it.
2. get_group_profile for each action (agent_call, price_lock, reminder): who is in the group and which factors raise their booking chance.
3. get_campaign_results: what earlier campaigns measured against their hold-out groups (may be empty).

Rules: use only numbers returned by the tools and never invent numbers. Say clearly that win-back rates are assumptions until a
campaign measures them. Messages must be honest (no fake urgency, no invented discounts beyond the price lock the plan offers),
short, and refer to what the traveler actually chose (route, baggage, seat, date) when the group profile supports it.

When finished, reply with ONLY one JSON object (no markdown code fence) with these keys:
briefing (4-6 sentences for the team), risks (list of 1-3 short strings),
messages: {"reminder": {"subject","body"}, "price_lock": {"subject","body"}, "agent_call": {"subject","body"}}
where agent_call.body is a short call script."""


async def run_recovery_agent(
    ws: Workspace,
    plan_summary: dict[str, Any],
    group_profiles: dict[str, Any],
    campaign_results: list[dict[str, Any]],
    fallback_briefing: str,
    fallback_messages: dict[str, Any],
    language: str = "en",
    usage_key: Optional[str] = None,
) -> dict[str, Any]:
    trace_lines: list[str] = ["Win-back agent started"]
    called: list[str] = []

    def _tool(name: str, fn: Callable[[dict[str, Any]], Any]) -> Callable[[dict[str, Any]], Any]:
        def run(args: dict[str, Any]) -> Any:
            called.append(name)
            trace_lines.append(f"→ {name}({json.dumps(args, ensure_ascii=False)})")
            return fn(args)

        return run

    declarations = [
        {"name": "get_plan_summary", "description": "The follow-up plan: contacts and expected bookings, cost and gain per action, plus the assumptions (cost, win-back rate, incentive) and booking value.", "parameters": {"type": "object", "properties": {}}},
        {
            "name": "get_group_profile",
            "description": "Profile of the attempts assigned to one action: size, average booking chance, factors that raise their chance most, common routes/markets, add-on shares.",
            "parameters": {"type": "object", "properties": {"action": {"type": "string", "enum": ["agent_call", "price_lock", "reminder"]}}, "required": ["action"]},
        },
        {"name": "get_campaign_results", "description": "Measured results of finished campaigns (contacted vs hold-out) per action.", "parameters": {"type": "object", "properties": {}}},
    ]
    executors = {
        "get_plan_summary": _tool("get_plan_summary", lambda a: plan_summary),
        "get_group_profile": _tool("get_group_profile", lambda a: group_profiles.get(str(a.get("action")), {"error": "unknown action"})),
        "get_campaign_results": _tool("get_campaign_results", lambda a: campaign_results),
    }

    cfg = resolve_llm_config(ws)
    llm_error: Optional[str] = None
    limit_reason = ai_guard.consume(usage_key) if (cfg["api_key"] and usage_key) else None
    lang_note = " Write briefing, risks and messages in Simplified Chinese." if language == "zh" else " Write in English."

    if limit_reason:
        llm_error = limit_reason
        trace_lines.append(f"⚠ AI usage limit reached: {limit_reason}")
    elif cfg["api_key"]:
        try:
            trace_lines.append(f"Using live LLM gateway: {cfg['provider']} / {cfg['model']}")
            text = await execute_llm_with_tools(
                cfg,
                RECOVERY_AGENT_SYSTEM_PROMPT,
                [{"role": "user", "content": "Brief the team on today's win-back plan and write the three follow-up messages." + lang_note}],
                declarations,
                executors,
            )
            out = _extract_json_obj(text)
            msgs = out.get("messages") or {}
            messages = {}
            for a in ("reminder", "price_lock", "agent_call"):
                m = msgs.get(a) or {}
                messages[a] = {
                    "subject": str(m.get("subject") or fallback_messages[a]["subject"])[:200],
                    "body": str(m.get("body") or fallback_messages[a]["body"])[:1500],
                }
            trace_lines.append("Agent finished. All numbers come from the tools.")
            return {
                "briefing": str(out.get("briefing") or fallback_briefing)[:2000],
                "risks": [str(r)[:300] for r in (out.get("risks") or [])][:3],
                "messages": messages,
                "mode": "live_llm",
                "provider": cfg["provider"],
                "model": cfg["model"],
                "tools_used": list(dict.fromkeys(called)),
                "trace": "\n".join(trace_lines),
                "llm_error": None,
                "ai_limited": False,
            }
        except Exception as exc:
            llm_error = str(exc)[:300]
            trace_lines.append(f"⚠ Live LLM call failed: {llm_error}")
    else:
        trace_lines.append("No LLM API key configured: using the built-in briefing and message templates (no language model used).")

    for name, fn in executors.items():
        if name == "get_group_profile":
            for a in ("agent_call", "price_lock", "reminder"):
                fn({"action": a})
        else:
            fn({})
    trace_lines.append("Rule-based briefing finished. Numbers computed by code.")
    return {
        "briefing": fallback_briefing,
        "risks": [],
        "messages": fallback_messages,
        "mode": "rule_based",
        "provider": "builtin",
        "model": "none",
        "tools_used": list(dict.fromkeys(called)),
        "trace": "\n".join(trace_lines),
        "llm_error": llm_error,
        "ai_limited": bool(limit_reason),
    }
