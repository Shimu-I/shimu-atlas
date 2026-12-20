# Shimu Atlas as one container: the built web app plus the FastAPI server.
#   docker build -t shimu-atlas .
# Render builds this same file. Configuration comes from ATLAS_* environment variables (see docs/DEPLOYMENT.md).

# ---- 1. build the web app
FROM node:22-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# ---- 2. the server
FROM python:3.13-slim AS app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /app
COPY requirements.txt .
# Test-only packages are left out of the image.
RUN grep -v -E '^(pytest|httpx)' requirements.txt > requirements.prod.txt && pip install -r requirements.prod.txt
COPY alembic.ini ./
COPY backend ./backend
COPY --from=web /web/dist ./frontend/dist
RUN useradd --create-home --uid 10001 atlas \
 && mkdir -p /data/database /data/books /data/covers /data/backups \
 && chown -R atlas /data
USER atlas
ENV ATLAS_DATA_DIR=/data ATLAS_FRONTEND_DIST=/app/frontend/dist
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD python -c "import os,urllib.request as u; u.urlopen('http://127.0.0.1:%s/api/health' % os.environ.get('PORT','8000'), timeout=4)"
# Update the database tables to the newest version, then start. $PORT is set by the host (default 8000).
# --proxy-headers lets the sign-in limiter see each visitor's real address behind the host's proxy.
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn backend.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]
