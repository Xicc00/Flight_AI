"""Takes screenshots of the main pages of a running FlightPulse server (used by the UI screenshots workflow).

    python .github/scripts/ui_screenshots.py http://127.0.0.1:8000 out_dir
"""

import json
import sys
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000"
OUT = Path(sys.argv[2] if len(sys.argv) > 2 else "screenshots")
OUT.mkdir(parents=True, exist_ok=True)

req = urllib.request.Request(f"{BASE}/api/auth/demo-switch", data=json.dumps({"role": "admin"}).encode(), headers={"Content-Type": "application/json"})
login = json.loads(urllib.request.urlopen(req).read())
token, ws_id = login["access_token"], login["workspaces"][0]["id"]

NAV_ORDER = ["today", "explain", "campaigns", "model", "check", "week", "compare", "lab", "copilot", "pilot", "settings"]
PAGES = ["today", "explain", "campaigns", "model", "pilot", "week"]

with sync_playwright() as p:
    browser = p.chromium.launch()
    for lang in ("en", "zh"):
        c0 = browser.new_context(viewport={"width": 1440, "height": 900})
        c0.add_init_script(f"localStorage.setItem('flightpulse.lang', '{lang}');")
        pg0 = c0.new_page()
        pg0.goto(BASE)
        pg0.wait_for_timeout(2500)
        pg0.screenshot(path=str(OUT / f"{lang}-0-login.jpg"), full_page=True, type="jpeg", quality=55)
        c0.close()
    for lang in ("en", "zh"):
        ctx = browser.new_context(viewport={"width": 1440, "height": 1000})
        ctx.add_init_script(
            f"localStorage.setItem('flightpulse.token', '{token}');"
            f"localStorage.setItem('flightpulse.workspace_id', '{ws_id}');"
            f"localStorage.setItem('flightpulse.lang', '{lang}');"
        )
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(BASE)
        page.wait_for_timeout(3500)
        for i, key in enumerate(PAGES):
            if i > 0:
                page.locator("nav button").nth(NAV_ORDER.index(key)).click()
                page.wait_for_timeout(3500)
            page.screenshot(path=str(OUT / f"{lang}-{i + 1}-{key}.jpg"), full_page=True, type="jpeg", quality=55)
        if lang == "en":
            # Run the rule-based AI briefing on the win-back list
            page.locator("nav button").nth(0).click()
            page.wait_for_timeout(2500)
            page.get_by_role("button", name="AI: brief the team & draft messages").click()
            page.wait_for_timeout(3000)
            page.screenshot(path=str(OUT / "en-6-today-briefing.jpg"), full_page=True, type="jpeg", quality=55)
        (OUT / f"{lang}-errors.txt").write_text("\n".join(errors) or "no page errors", encoding="utf-8")
        ctx.close()
    browser.close()
print("screenshots in", OUT)
