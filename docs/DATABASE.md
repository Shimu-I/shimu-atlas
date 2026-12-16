# Database

Atlas uses **PostgreSQL 18** with the **pgvector** extension, run in Docker on your own laptop. Nothing leaves your machine.

## Why PostgreSQL (and why this setup)

- It is free, open source and one of the most trusted databases in the world: full transactions, proper constraints, online backups, and room to grow far beyond one person.
- **pgvector** is built for the AI search planned in Phase 3, in the same database as your books, so deleting a book can remove its text and vectors in one transaction.
- PostgreSQL's built-in full-text search will serve keyword search later.
- It runs in **Docker**, so there is nothing to install on Ubuntu except Docker, and it can be upgraded or removed cleanly.
- The data lives in a **Docker volume** (on Docker's own Linux disk). It never touches Git, and it works even though your project folder is on a Windows-formatted disk, which databases do not like.
- It listens on `127.0.0.1:5433` only: not your network, and not your phone. Phones talk to Atlas, never to the database.

SQLite is still used for the quick automated tests (and as a fallback if no database URL is set), but the real app runs on PostgreSQL. The whole test suite also passes on a real PostgreSQL (see below).

## Install Docker (once)

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker "$USER"      # then log out and back in
docker compose version               # should print a version
```

## Everyday use

`scripts/start.sh` starts PostgreSQL (if it is not running), applies migrations and starts Atlas. PostgreSQL itself keeps running in the background and starts again after a reboot (`restart: unless-stopped`).

| Task | Command |
|------|---------|
| Is the database up? | `docker compose ps` |
| Stop it | `docker compose stop db` |
| Look inside | `docker compose exec db psql -U atlas -d atlas` then `\dt` |
| Logs | `docker compose logs db` |

## Backups

```bash
scripts/backup.sh                  # safe while Atlas is running
scripts/restore.sh data/backups/atlas-2026-12-13_101500
```

A backup folder holds a PostgreSQL dump, your PDFs and covers, row counts, and SHA-256 checksums. The script:
- checks the dump can be read, and **refuses to finish if any book in the database has no PDF on disk**, so a bad backup is never kept;
- builds each backup in a staging folder, so a failed run cannot damage earlier backups;
- keeps the newest 14.

`restore.sh` verifies the checksums first, asks you to type `RESTORE`, restores, then compares row counts with the backup before touching your PDF folder. **Copy `data/backups/` to an external disk regularly**: a backup on the same laptop does not survive that laptop failing.

## Using your own PostgreSQL instead

Set `ATLAS_DATABASE_URL=postgresql://user:password@host:port/dbname` and `ATLAS_MANAGE_DB=false` in `.env`. Use PostgreSQL 15 or newer. For backups, `pg_dump`/`pg_restore` on your machine must be the same major version as the server or newer.

## What was verified

- All migrations, and the full backend test suite (73 tests, 1 SQLite-only test skipped), pass on a real PostgreSQL 16. Migrations also reverse and re-apply cleanly, and a test fails if a model change has no migration.
- A full drill on PostgreSQL: upload books, record progress, back up, destroy the database and the PDFs, restore, and confirm the books, the saved page, the PDF and the cover all came back. A tampered backup is refused, and so is a backup with a missing PDF.
- **Not verified here:** the Docker image itself (`pgvector/pgvector:pg18`) and `docker compose` on your laptop, because Docker could not run in the build environment. PostgreSQL 18 and pgvector were not run either; the tests ran on PostgreSQL 16. If `scripts/start.sh` fails at the database step, send me the output.

## Troubleshooting

| Symptom | What to check |
|---------|---------------|
| "Docker with the Compose plugin is needed" | Install Docker (above) |
| "permission denied ... docker.sock" | Run `sudo usermod -aG docker "$USER"`, then log out and in |
| Start script hangs at "Starting PostgreSQL" | `docker compose logs db`; check nothing else uses port 5433 |
| "password authentication failed" | `.env` passwords must match the first one used. To start over on an empty library: `docker compose down -v`, delete the two `ATLAS_DB_PASSWORD`/`ATLAS_DATABASE_URL` lines from `.env`, run `scripts/start.sh` (this deletes the database, not your PDFs) |
| Atlas says it cannot reach the server | Is Docker running? `docker compose ps` |
