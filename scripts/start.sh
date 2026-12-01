#!/usr/bin/env bash
# Start Shimu Atlas as one process: API + the built app, bound to this computer only (127.0.0.1).
# Phones reach it through Tailscale (see docs/PHONE_ACCESS.md), never directly.
#   scripts/start.sh             start (builds the frontend first if it has not been built)
#   scripts/start.sh --rebuild   rebuild the frontend, then start
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -x .venv/bin/python ]; then
  echo "No .venv found. Follow 'Setup (Ubuntu)' in README.md first." >&2
  exit 1
fi
# shellcheck disable=SC1091
source .venv/bin/activate

if [ "${1:-}" = "--rebuild" ] || [ ! -f frontend/dist/index.html ]; then
  echo "Building the frontend..."
  (cd frontend && npm ci && npm run build)
fi

alembic upgrade head   # safe to repeat: only applies migrations that are missing
exec uvicorn backend.main:app --host 127.0.0.1 --port "${ATLAS_PORT:-8000}"
