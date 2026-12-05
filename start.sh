#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PORT="${PORT:-8000}"

if [ ! -f "$REPO_ROOT/frontend/dist/index.html" ]; then
  echo "[1/2] Building production React SPA..."
  (cd "$REPO_ROOT/frontend" && npm install && npm run build)
fi

echo "[2/2] Starting FlightPulse AI full-stack server on http://0.0.0.0:${PORT} ..."
cd "$REPO_ROOT/backend"
exec python -m uvicorn app.main:app --host 0.0.0.0 --port "${PORT}"
