# Tasks

## Phase 0 — Architecture
- [x] Architecture proposal approved (sqlite-vec, Tailscale, 1a–1f split)

## Phase 1 — Functional library
- [x] **1a Scaffold** — PR #1
- [ ] **1b Design system and app shell** — in review
  - [x] Tokens (Cherry Blossom palette), light + dark; contrast checker passes
  - [x] Shell: sidebar (rail on tablet), mobile bottom nav + drawer, breadcrumbs, skip link
  - [x] Ctrl/Cmd+K command palette (pages, theme, sign out)
  - [x] Components: Button, Input, Dialog, Toast, EmptyState, PageHeader
  - [x] Sign-in / first-run setup screen wired to the real API
  - [x] 11 sections incl. Analytics as honest empty states; Settings shows real server status
  - [x] 9 frontend tests; no horizontal overflow at 360/390/768/1024/1440
  - [ ] Checked by you on your own screen and phone
- [ ] **1c Library** — in review
  - [x] Upload with magic-byte check, size limit, SHA-256 dedupe, metadata + cover from the PDF
  - [x] Grid/list, search (title, author), status + category filters, sort, pagination (URL state)
  - [x] Book page: edit details, status, rating, open PDF, delete with confirmation
  - [x] Status changes recorded in `status_events` (for Analytics)
  - [x] PDFs and covers only served to signed-in users, with HTTP range support
  - [x] 46 backend + 24 frontend tests; end-to-end run in a real browser against the real backend
  - [ ] Tried by you with your real PDFs
- [ ] 1d PDF reader (progress sync, bookmarks) — writes `reading_sessions` / `progress_events`
- [x] 1e Dashboard (real data only): continue reading, today's time, streak, in progress, recently added
- [x] Performance pass: code splitting, in-memory cache, preload on hover, skeletons, transitions
- [x] Aurora redesign: new look, 3-state sidebar, glass cards
- [ ] 1f Test on PC and phone

## Later phases
- [x] Recommendation engine design written (docs/RECOMMENDATION_DESIGN.md); awaiting your answers to its 3 open questions
- [ ] **Phone access** — in review
  - [x] Backend serves the built app (deep links, HEAD, safe paths, cache headers, strict CSP on app pages)
  - [x] Installable PWA: manifest, generated icons, service worker that never touches /api, install panel in Settings
  - [x] Phone fixes: no iOS input zoom, 44px+ tap targets, plain-language offline screen with Try again
  - [x] scripts/start.sh, systemd service file, docs/PHONE_ACCESS.md
  - [x] 60 backend + 39 frontend tests; emulated Pixel 7 + iPhone 14 run (39 checks)
  - [ ] Tried by you on a real phone over Tailscale
- [x] Phase 2a Notes: Markdown editor, autosave with conflict check, tags, search, trash, book/page links
- [ ] Phase 2b Highlights · 2c search across notes and highlights, export
- [ ] Phase 3 RAG · 3 RAG · 4 Careers · 5 Recommendations (R0–R4 in the design doc)
- [ ] Phase 6 Projects + **Analytics** (see docs/ANALYTICS_PLAN.md)
- [ ] Phase 7 PWA, remote access, backup/restore

## Known gaps (not built on purpose)
- No offline reading: the phone needs the laptop to be reachable (the app says so clearly).
- No push notifications.
- Career-relevance filter: needs the career module (Phase 4).
- Search is a plain title/author match, which is plenty for ~19 books; full-text search over book contents arrives with Phase 3.
- No bulk edit, and no separate screens for managing authors or categories yet.
- Titles and authors come from PDF metadata, which is sometimes wrong or missing: check them once after adding.
- Toasts exist but nothing triggers them yet.
- Global search currently covers pages and commands only; books and notes join when those exist.
- No PWA manifest or service worker yet (Phase 7).

## Owner feedback round
- [x] Login screen removed (single-user; optional `ATLAS_AUTH_REQUIRED=true`)
- [x] New Midnight Indigo theme with violet-to-blue gradients, refreshed icons and screenshots
- [x] Fixed: `backend/models` was hidden by `.gitignore` so fresh clones failed

## Database: PostgreSQL
- [x] Switched to PostgreSQL 18 + pgvector in Docker (owner's choice); SQLite kept for fast tests
- [x] Engine, migrations, case-insensitive search made database-neutral; full suite passes on real PostgreSQL 16
- [x] Fixed a real bug found by the new tests: two simultaneous uploads of the same file could delete the stored PDF
- [x] `scripts/backup.sh` / `restore.sh` with checksums, missing-file check and verified restore drill
- [ ] Tried by you: Docker install, `scripts/start.sh` first run, a backup and a restore

## Phase 1d: Reader
- [x] Reading progress API with revisions (stale device gets 409 instead of overwriting), migration 0003
- [x] Reader page (pdf.js 6): page, zoom, fit width, jump, keyboard, phone layout; saves page, resumes on reopen
- [x] Start/Continue reading button on the book page; first read moves book to Currently reading
- [x] 1d-2: bookmarks, text layer (select/copy), active reading time sessions (migration 0004)
- [ ] Tried by you with real books on laptop and phone
