"""Limits that protect a public deployment: live-LLM usage, sign-in attempts and registrations.

All counters live in memory and are shared by the one app process (the Docker image runs a single
uvicorn worker). They reset on restart, which is acceptable for these purposes: the limits only
need to stop bursts and runaway API bills, not keep a permanent record.
"""

from __future__ import annotations

import threading
import time
from collections import defaultdict, deque
from datetime import datetime, timezone
from typing import Callable, Optional


class SlidingWindow:
    """Counts events per key inside a moving time window."""

    def __init__(self, clock: Callable[[], float] = time.monotonic):
        self._events: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()
        self._clock = clock

    def _trim(self, key: str, window_s: float, now: float) -> deque[float]:
        q = self._events[key]
        while q and now - q[0] >= window_s:
            q.popleft()
        return q

    def count(self, key: str, window_s: float) -> int:
        with self._lock:
            return len(self._trim(key, window_s, self._clock()))

    def add(self, key: str) -> None:
        with self._lock:
            self._events[key].append(self._clock())

    def retry_after(self, key: str, window_s: float, limit: int) -> int:
        """Seconds until the key drops below the limit again (0 if it already is)."""
        with self._lock:
            now = self._clock()
            q = self._trim(key, window_s, now)
            if len(q) < limit:
                return 0
            return max(1, int(window_s - (now - q[len(q) - limit])) + 1)

    def clear(self, key: str) -> None:
        with self._lock:
            self._events.pop(key, None)


class AIUsageGuard:
    """Hourly limit per user and a daily limit for the whole server on live LLM calls."""

    def __init__(
        self,
        hourly_per_user: int,
        daily_total: int,
        clock: Callable[[], float] = time.monotonic,
        today: Callable[[], str] = lambda: datetime.now(timezone.utc).strftime("%Y-%m-%d"),
    ):
        self.hourly_per_user = hourly_per_user
        self.daily_total = daily_total
        self._window = SlidingWindow(clock)
        self._today = today
        self._day = ""
        self._day_count = 0
        self._lock = threading.Lock()

    def consume(self, user_key: str) -> Optional[str]:
        """Takes one call from the allowance. Returns None if allowed, else the reason it is not."""
        with self._lock:
            day = self._today()
            if day != self._day:
                self._day, self._day_count = day, 0
            if self.daily_total > 0 and self._day_count >= self.daily_total:
                return f"The server's daily AI limit ({self.daily_total} calls) is used up; it resets at 00:00 UTC."
            if self.hourly_per_user > 0:
                used = self._window.count(user_key, 3600)
                if used >= self.hourly_per_user:
                    wait_min = max(1, self._window.retry_after(user_key, 3600, self.hourly_per_user) // 60)
                    return f"You have used your {self.hourly_per_user} AI calls for this hour; try again in about {wait_min} min."
            self._window.add(user_key)
            self._day_count += 1
            return None

    def usage(self, user_key: str) -> dict[str, int]:
        with self._lock:
            day_count = self._day_count if self._day == self._today() else 0
        return {
            "user_hour_used": self._window.count(user_key, 3600),
            "user_hour_limit": self.hourly_per_user,
            "day_used": day_count,
            "day_limit": self.daily_total,
        }


class LoginThrottle:
    """Blocks sign-in for a while after too many failed attempts, per account and per address."""

    def __init__(self, window_min: int, max_fails_account: int, max_fails_ip: int, clock: Callable[[], float] = time.monotonic):
        self.window_s = window_min * 60
        self.max_fails_account = max_fails_account
        self.max_fails_ip = max_fails_ip
        self._fails = SlidingWindow(clock)

    def retry_after(self, email: str, ip: str) -> int:
        email = email.strip().lower()
        return max(
            self._fails.retry_after(f"acct:{email}", self.window_s, self.max_fails_account),
            self._fails.retry_after(f"ip:{ip}", self.window_s, self.max_fails_ip),
        )

    def record_failure(self, email: str, ip: str) -> None:
        self._fails.add(f"acct:{email.strip().lower()}")
        self._fails.add(f"ip:{ip}")

    def record_success(self, email: str) -> None:
        self._fails.clear(f"acct:{email.strip().lower()}")


def _build_singletons():
    from ..config import settings

    return (
        AIUsageGuard(settings.AI_USER_HOURLY_LIMIT, settings.AI_DAILY_LIMIT),
        LoginThrottle(settings.LOGIN_WINDOW_MIN, settings.LOGIN_MAX_FAILS_ACCOUNT, settings.LOGIN_MAX_FAILS_IP),
        SlidingWindow(),
    )


ai_guard, login_throttle, register_window = _build_singletons()


def client_ip(request) -> str:
    """The visitor's address as seen by our own reverse proxy (Caddy / nginx).

    The last X-Forwarded-For entry is the one our proxy added; earlier entries come from the
    visitor's side and could be made up to dodge the sign-in limits.
    """
    from ..config import settings

    if settings.TRUST_PROXY_HEADERS:
        fwd = request.headers.get("x-forwarded-for", "")
        parts = [p.strip() for p in fwd.split(",") if p.strip()]
        if parts:
            return parts[-1]
        real = request.headers.get("x-real-ip", "").strip()
        if real:
            return real
    return request.client.host if request.client else "unknown"
