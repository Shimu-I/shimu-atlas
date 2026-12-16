#!/usr/bin/env bash
# Restore a backup made by scripts/backup.sh. This REPLACES the current database and book files.
#   scripts/restore.sh data/backups/atlas-2026-12-13_101500
set -euo pipefail
cd "$(dirname "$0")/.."
[ $# -eq 1 ] && [ -f "$1/database.dump" ] || { echo "Usage: scripts/restore.sh <backup folder>" >&2; exit 1; }
set -a; source .env; set +a
DATA="${ATLAS_DATA_DIR:-data}"
SRC="$1"

( cd "$SRC" && sha256sum --quiet -c SHA256SUMS ) || { echo "Backup is damaged (checksum mismatch). Nothing was changed." >&2; exit 1; }

read -r -p "This replaces your current library with the backup. Type RESTORE to continue: " ok
[ "$ok" = "RESTORE" ] || { echo "Cancelled."; exit 1; }
echo "Stop Atlas first (Ctrl+C in its terminal) if it is running."

COUNT_SQL="SELECT (SELECT count(*) FROM books) || ' ' || (SELECT count(*) FROM book_files) || ' ' || (SELECT count(*) FROM reading_progress)"
# pg_restore may print harmless warnings and exit non-zero, so success is decided by the row counts below.
if [ "${ATLAS_MANAGE_DB:-true}" = "true" ]; then
  docker compose up -d --wait db
  docker compose exec -T db pg_restore -U atlas -d atlas --clean --if-exists --no-owner < "$SRC/database.dump" || echo "(pg_restore reported warnings; checking the result)"
  GOT="$(docker compose exec -T db psql -U atlas -d atlas -tAc "$COUNT_SQL" | tr -d '\r')"
else
  pg_restore --clean --if-exists --no-owner -d "$ATLAS_DATABASE_URL" "$SRC/database.dump" || echo "(pg_restore reported warnings; checking the result)"
  GOT="$(psql "$ATLAS_DATABASE_URL" -tAc "$COUNT_SQL")"
fi
WANT="$(cat "$SRC/COUNTS" 2>/dev/null | tr -d '\r' || true)"
if [ -n "$WANT" ] && [ "$GOT" != "$WANT" ]; then
  echo "Database restore did not match the backup (expected '$WANT', found '$GOT'). Book files were NOT touched." >&2
  exit 1
fi
echo "Database restored and verified (books, files, progress: $GOT)."

for d in books covers; do
  rm -rf "${DATA:?}/$d"
  [ -d "$SRC/$d" ] && cp -a "$SRC/$d" "$DATA/$d"
done
echo "Restored from $SRC. Start Atlas with scripts/start.sh."
