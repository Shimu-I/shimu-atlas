#!/usr/bin/env bash
# Back up everything personal: the database (a consistent PostgreSQL dump) and your PDFs/covers.
#   scripts/backup.sh                  -> data/backups/atlas-YYYY-MM-DD_HHMMSS/
# Safe to run while Atlas is running. Keeps the newest 14 backups. Copy data/backups/ to an
# external disk too: a backup on the same computer does not protect against that computer failing.
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; source .env; set +a

DATA="${ATLAS_DATA_DIR:-data}"
# Build in a private staging folder and only give it its final name once it is complete and verified,
# so a failed run can never damage an earlier backup.
FINAL="$DATA/backups/atlas-$(date +%F_%H%M%S)"
N=1; while [ -e "$FINAL" ]; do N=$((N + 1)); FINAL="$DATA/backups/atlas-$(date +%F_%H%M%S)-$N"; done
DEST="$DATA/backups/.partial-$$"
mkdir -p "$DEST"
trap 'rm -rf "$DEST"' ERR

if [ "${ATLAS_MANAGE_DB:-true}" = "true" ]; then
  docker compose exec -T db pg_dump -U atlas -d atlas --format=custom > "$DEST/database.dump"
else
  pg_dump "$ATLAS_DATABASE_URL" --format=custom > "$DEST/database.dump"
fi

# The dump must be readable, or it is not a backup.
if [ "${ATLAS_MANAGE_DB:-true}" = "true" ]; then
  docker compose exec -T db pg_restore --list < "$DEST/database.dump" > /dev/null
else
  pg_restore --list "$DEST/database.dump" > /dev/null
fi

# Row counts, so a restore can prove it brought everything back.
COUNT_SQL="SELECT (SELECT count(*) FROM books) || ' ' || (SELECT count(*) FROM book_files) || ' ' || (SELECT count(*) FROM reading_progress)"
if [ "${ATLAS_MANAGE_DB:-true}" = "true" ]; then
  docker compose exec -T db psql -U atlas -d atlas -tAc "$COUNT_SQL" > "$DEST/COUNTS"
else
  psql "$ATLAS_DATABASE_URL" -tAc "$COUNT_SQL" > "$DEST/COUNTS"
fi

# Every book in the database must have its PDF on disk, or this backup could not bring the book back.
FILES_SQL="SELECT stored_name FROM book_files"
if [ "${ATLAS_MANAGE_DB:-true}" = "true" ]; then
  NAMES="$(docker compose exec -T db psql -U atlas -d atlas -tAc "$FILES_SQL" | tr -d '\r')"
else
  NAMES="$(psql "$ATLAS_DATABASE_URL" -tAc "$FILES_SQL")"
fi
MISSING=0
while IFS= read -r name; do
  [ -z "$name" ] && continue
  if [ ! -f "$DATA/books/$name" ]; then echo "MISSING book file: $name" >&2; MISSING=$((MISSING + 1)); fi
done <<< "$NAMES"
if [ "$MISSING" -gt 0 ]; then
  echo "Backup stopped: $MISSING book file(s) listed in the database are not in $DATA/books. Nothing was kept." >&2
  exit 1
fi

for d in books covers; do
  [ -d "$DATA/$d" ] && cp -a "$DATA/$d" "$DEST/$d"
done
( cd "$DEST" && find . -type f ! -name SHA256SUMS -print0 | xargs -0 sha256sum > SHA256SUMS )

trap - ERR
mv "$DEST" "$FINAL"
# Keep the newest 14.
ls -1d "$DATA"/backups/atlas-* 2>/dev/null | sort | head -n -14 | xargs -r rm -rf
echo "Backup written to $FINAL ($(du -sh "$FINAL" | cut -f1))"
