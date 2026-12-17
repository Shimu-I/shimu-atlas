#!/usr/bin/env bash
# Start Shimu Atlas: PostgreSQL (in Docker) + one app process, bound to this computer only (127.0.0.1).
# Phones reach it through Tailscale (see docs/PHONE_ACCESS.md), never directly.
#   scripts/start.sh             start (builds the frontend first if it has not been built)
#   scripts/start.sh --rebuild   rebuild the frontend, then start
# Own PostgreSQL instead of Docker? Set ATLAS_DATABASE_URL and ATLAS_MANAGE_DB=false in .env.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -x .venv/bin/python ]; then
  echo "No .venv found. Follow 'Setup (Ubuntu)' in README.md first." >&2
  exit 1
fi
# shellcheck disable=SC1091
source .venv/bin/activate

# First run: create .env with a random database password (never committed to Git).
[ -f .env ] || cp .env.example .env
if ! grep -q '^ATLAS_DATABASE_URL=' .env; then
  PW="$(python -c 'import secrets; print(secrets.token_hex(16))')"
  {
    echo ""
    echo "# Added by scripts/start.sh on first run. Keep this file private."
    echo "ATLAS_DB_PASSWORD=$PW"
    echo "ATLAS_DATABASE_URL=postgresql://atlas:$PW@127.0.0.1:5433/atlas"
  } >> .env
  echo "Created a database password in .env"
fi
set -a; source .env; set +a

if [ "${ATLAS_MANAGE_DB:-true}" = "true" ]; then
  if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
    echo "Docker with the Compose plugin is needed for the database. See docs/DATABASE.md ('Install Docker')." >&2
    exit 1
  fi
  echo "Starting PostgreSQL..."
  docker compose up -d --wait db
fi

if [ "${1:-}" = "--rebuild" ] || [ ! -f frontend/dist/index.html ]; then
  echo "Building the frontend..."
  (cd frontend && npm ci && npm run build)
fi

alembic upgrade head   # safe to repeat: only applies migrations that are missing
exec uvicorn backend.main:app --host 127.0.0.1 --port "${ATLAS_PORT:-8000}"
