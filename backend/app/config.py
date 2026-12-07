import os
import secrets
from pathlib import Path


BASE_DIR = Path(__file__).resolve().parent.parent  # backend/
REPO_DIR = BASE_DIR.parent
STORAGE_DIR = Path(os.getenv("STORAGE_DIR", str(BASE_DIR / "storage")))
DATASETS_DIR = STORAGE_DIR / "datasets"
MODELS_DIR = STORAGE_DIR / "models"
BUNDLED_DATA_DIR = BASE_DIR / "data"
FRONTEND_DIST_DIR = REPO_DIR / "frontend" / "dist"

for d in (STORAGE_DIR, DATASETS_DIR, MODELS_DIR):
    d.mkdir(parents=True, exist_ok=True)


def _load_dotenv_if_present() -> None:
    env_file = REPO_DIR / ".env"
    if not env_file.exists():
        return
    for raw_line in env_file.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k = k.strip()
        v = v.strip().strip('"').strip("'")
        if k and k not in os.environ:
            os.environ[k] = v


_load_dotenv_if_present()

# Placeholder secrets that were shipped in earlier versions of this repo. They are public,
# so they are treated exactly like "no secret set".
_KNOWN_WEAK_SECRETS = {
    "flightpulse-dev-secret-key-change-in-production-2026",
    "change-me-in-production-min-32-chars",
    "change-this-to-a-long-random-secret-in-production-min-32-chars",
}


def _resolve_jwt_secret() -> str:
    """Use JWT_SECRET_KEY if it is a real secret; otherwise create a random one and keep it in storage.

    A token signed with a public placeholder secret could be forged by anyone, so the
    placeholders above are never used. The generated secret is stored in STORAGE_DIR so
    sessions survive a restart (the Docker volume / Render disk keeps it).
    """
    env_val = os.getenv("JWT_SECRET_KEY", "").strip()
    if env_val and env_val not in _KNOWN_WEAK_SECRETS and len(env_val) >= 32:
        return env_val
    secret_file = STORAGE_DIR / ".jwt_secret"
    try:
        if secret_file.exists():
            stored = secret_file.read_text(encoding="utf-8").strip()
            if len(stored) >= 32:
                return stored
        generated = secrets.token_urlsafe(48)
        secret_file.write_text(generated, encoding="utf-8")
        try:
            secret_file.chmod(0o600)
        except OSError:
            pass
        return generated
    except OSError:
        # Read-only storage: fall back to a per-process secret (users log in again after a restart).
        return secrets.token_urlsafe(48)


def _env_flag(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


class Settings:
    APP_NAME: str = "FlightPulse AI — Flight Booking Conversion Assistant"
    APP_VERSION: str = "2.1.0"
    APP_ENV: str = os.getenv("APP_ENV", "production")
    JWT_SECRET_KEY: str = _resolve_jwt_secret()
    JWT_ALGORITHM: str = "HS256"

    # One-click demo accounts (no password). Handy for a classroom demo, but anyone who can
    # reach the server can then act as the demo admin. Set DEMO_LOGIN_ENABLED=false on a
    # public deployment.
    DEMO_LOGIN_ENABLED: bool = _env_flag("DEMO_LOGIN_ENABLED", True)

    # Largest accepted upload (CSV export or forest.json), in megabytes.
    MAX_UPLOAD_MB: int = int(os.getenv("MAX_UPLOAD_MB", "50"))
    ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "10080"))

    DATABASE_URL: str = os.getenv(
        "DATABASE_URL", f"sqlite:///{(STORAGE_DIR / 'flightpulse.db').as_posix()}"
    )

    CORS_ORIGINS: list[str] = [
        o.strip()
        for o in os.getenv(
            "CORS_ORIGINS",
            "http://localhost:5173,http://localhost:8000,http://127.0.0.1:5173,http://127.0.0.1:8000",
        ).split(",")
        if o.strip()
    ]

    # Default Server-Level LLM Gateway Config
    LLM_PROVIDER: str = os.getenv("LLM_PROVIDER", "gemini")
    LLM_API_KEY: str = os.getenv("LLM_API_KEY", "")
    LLM_MODEL: str = os.getenv("LLM_MODEL", "")
    # How long Gemini 4 models think before answering: low | medium | high | xhigh (Google's default is high).
    # The copilot's questions are look-ups, so low keeps answers fast; raise it for harder questions.
    GEMINI_THINKING_LEVEL: str = os.getenv("GEMINI_THINKING_LEVEL", "low")
    LLM_BASE_URL: str = os.getenv("LLM_BASE_URL", "")
    GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "")
    OPENAI_API_KEY: str = os.getenv("OPENAI_API_KEY", "")
    ANTHROPIC_API_KEY: str = os.getenv("ANTHROPIC_API_KEY", "")
    DEEPSEEK_API_KEY: str = os.getenv("DEEPSEEK_API_KEY", "")


settings = Settings()
