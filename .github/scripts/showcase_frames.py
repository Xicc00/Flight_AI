"""Captures the frames of the showcase video from a running FlightPulse server (English, 1920x1080)."""

import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000"
OUT = Path(sys.argv[2] if len(sys.argv) > 2 else "frames")
OUT.mkdir(parents=True, exist_ok=True)
NAV = ["today", "explain", "campaigns", "model", "check", "week", "compare", "lab", "copilot", "pilot", "settings"]


def shot(page, name, full=False):
    page.screenshot(path=str(OUT / f"{name}.jpg"), type="jpeg", quality=90, full_page=full)
    print("frame", name)


def to_top(page, text, offset=28):
    page.get_by_text(text).first.evaluate(
        "(el, o) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - o)", offset
    )
    page.wait_for_timeout(900)
    page.mouse.move(5, 5)


def nav(page, key):
    page.locator("nav button").nth(NAV.index(key)).click()
    page.wait_for_timeout(2500)
    page.mouse.move(5, 5)


with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={"width": 1440, "height": 810}, device_scale_factor=4 / 3)
    ctx.add_init_script("localStorage.setItem('flightpulse.lang', 'en');")
    page = ctx.new_page()
    page.goto(BASE)
    page.wait_for_timeout(2500)
    shot(page, "f01-login")

    page.get_by_role("button", name="Platform admin").click()
    page.wait_for_timeout(4500)
    page.mouse.move(5, 5)
    shot(page, "f02-today")

    page.get_by_role("button", name="AI: brief the team & draft messages").click()
    page.wait_for_timeout(3500)
    page.get_by_text("Show tool calls").first.click()
    page.wait_for_timeout(5000)  # let the toast disappear
    to_top(page, "Briefing for the team", 60)
    shot(page, "f03-briefing")

    page.get_by_text("Follow-up list (ranked by expected gain)").scroll_into_view_if_needed()
    page.evaluate("window.scrollBy(0, -20)")
    page.wait_for_timeout(800)
    shot(page, "f04-list")

    page.locator("tbody tr").first.click()
    page.wait_for_timeout(3500)
    page.evaluate("window.scrollTo(0, 0)")
    page.mouse.move(5, 5)
    shot(page, "f05-explain")

    page.locator("select").filter(has_text="Mobile").first.select_option("Mobile")
    page.get_by_label("Extra baggage").uncheck()
    page.get_by_role("button", name="Recalculate chance").click()
    page.wait_for_timeout(2500)
    page.evaluate("window.scrollTo(0, 0)")
    page.mouse.move(5, 5)
    shot(page, "f06-whatif")

    page.get_by_text("Across all attempts: what moves the booking chance?").scroll_into_view_if_needed()
    page.evaluate("window.scrollBy(0, -20)")
    page.wait_for_timeout(800)
    shot(page, "f07-effects")

    nav(page, "campaigns")
    page.get_by_text("CMP-001").first.scroll_into_view_if_needed()
    page.evaluate("window.scrollBy(0, -40)")
    page.wait_for_timeout(800)
    shot(page, "f08-campaign-example")

    nav(page, "today")
    page.get_by_role("button", name="Approve & start").scroll_into_view_if_needed()
    page.wait_for_timeout(600)
    page.get_by_role("button", name="Approve & start").click()
    page.wait_for_timeout(5000)
    page.evaluate("window.scrollTo(0, 0)")
    page.get_by_text("CMP-002").first.scroll_into_view_if_needed()
    page.evaluate("window.scrollBy(0, -40)")
    page.mouse.move(5, 5)
    page.wait_for_timeout(800)
    shot(page, "f09-campaign-new")

    nav(page, "model")
    to_top(page, "Can the booking chances be trusted?", 40)
    page.wait_for_timeout(1200)
    shot(page, "f10-model")

    nav(page, "copilot")
    page.locator("form input[type=text]").fill("Who should we win back today, and how?")
    page.get_by_role("button", name="Ask").click()
    page.wait_for_timeout(6000)
    page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
    page.mouse.move(5, 5)
    page.wait_for_timeout(800)
    shot(page, "f12-chat")

    nav(page, "pilot")
    shot(page, "f11-pilot")
    browser.close()
