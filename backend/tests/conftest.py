"""Shared test setup. Runs before any test module imports the app, so the settings below apply."""

import os
import tempfile
from pathlib import Path

_TMP_DIR = tempfile.mkdtemp(prefix="flightpulse_test_")
os.environ["STORAGE_DIR"] = _TMP_DIR
os.environ["DATABASE_URL"] = f"sqlite:///{Path(_TMP_DIR, 'test.db').as_posix()}"
# Keep a local .env from changing the results: production rules, no LLM keys, demo login on,
# no background jobs (tests call the job functions directly).
os.environ["APP_ENV"] = "production"
os.environ["DEMO_LOGIN_ENABLED"] = "true"
os.environ["JOBS_ENABLED"] = "false"
for _k in ("LLM_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "DEEPSEEK_API_KEY", "LLM_BASE_URL", "LLM_PROVIDER"):
    os.environ[_k] = ""
