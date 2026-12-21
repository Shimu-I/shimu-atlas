# Development Log

## Phase 1a — Backend scaffold
- FastAPI app factory (`backend/main.py`); settings from `ATLAS_*` environment variables.
- SQLite with foreign keys ON and WAL; Alembic with batch mode for SQLite-safe changes.
- Auth: one owner account created via `/api/auth/setup` (only while no user exists); Argon2 hashes; session cookie is HttpOnly/SameSite=Lax and only its SHA-256 is stored; failed logins rate-limited per client.
- Decision: `NaiveDatetime` fields storing UTC, because this SQLModel version rejects naive datetimes otherwise.
- A test fails if a model changes without a migration.
- The AI layer is not present yet; `/api/health` reports `ai: not_configured`.

## Phase 1b — Design system and app shell
- Frontend: Vite + React + TypeScript + Tailwind v4, Lucide icons, Inter (UI) and Source Serif 4 (headings, reading).
- Tokens live in `frontend/src/styles/tokens.css`. `npm run check:contrast` reads that same file and checks WCAG AA in both themes.
- Palette: dark theme passes exactly as specified. Light theme needed two adjustments: secondary text `#69736a` to `#5a645b`, and control border to `#78837a`.
- Responsive design: phone gets bottom navigation plus a drawer; tablet gets an icon rail; desktop gets a collapsible labelled sidebar.
- Dialogs and the drawer use native `<dialog>` for focus trapping and Esc.
- Every page is a real empty state; no sample books, statistics or recommendations.
- Analytics module added to the roadmap (docs/ANALYTICS_PLAN.md). Its main effect today: the reader (1d) must record active-time reading sessions from the first release.
- Verified: type-check, production build, 9 tests, and screenshots at 360/390/768/1024/1440 in both themes against the live backend.

## Phase 1b (revision) — Cherry Blossom palette and fonts
- Replaced the forest-green identity with the supplied pink palette (Raisin Black, Silver Pink, Desert Sand, New York Pink, Deep Puce). Text pairings were sampled from the card itself; see docs/DESIGN_SYSTEM.md.
- Dark theme uses Raisin Black with pink headings; light theme uses a Desert Sand sidebar with navy headings and Deep Puce accents.
- Fonts: DM Serif Display (headings), DM Sans (interface), Source Serif 4 kept for reading. Inter removed.
- Contrast checker extended to 23 pairings per theme (headings, sidebar, errors, reading surface). One link colour was darkened to pass.
- Dependencies: frontend already on latest majors; backend minor updates applied (fastapi, httpx, pydantic).

## Phase 1c — Library
- New tables (migration 0002): authors, categories, books, book_authors, book_files, status_events. Authors and categories are normalised and reused case-insensitively; orphans are tidied on delete.
- Uploads stream to a temporary file while hashing; the first bytes must be `%PDF-`; size is capped by `ATLAS_MAX_UPLOAD_MB`. Stored names are the SHA-256, never the user's filename, so there is no path-traversal surface. Failed uploads remove every partial file.
- Duplicate detection is checked in code and enforced again by a UNIQUE constraint on `book_files.sha256`.
- Metadata comes from PyMuPDF; junk titles (e.g. "Microsoft Word - x.docx") fall back to the file name. Cover = first page rendered to a 360 px JPEG; a failed cover never blocks adding a book.
- `Completed` can only be set by the user via PATCH; every status change writes a `status_events` row (no row when nothing changed).
- Verification: tests were mutation-checked (deliberately breaking dedupe and status logging makes them fail). A real-browser run uploaded PDFs, hit duplicate and fake-file errors, searched, edited, deleted, and confirmed no horizontal overflow at 360/390/768/1024/1440 in both themes. Files on disk matched database rows after a delete.
- Decision: category is free text backed by a table (type a new one, or pick an existing one) instead of a fixed list.

## Recommendation design and dependency check
- PRs #1–#3 merged into `setup/init`; `main` created from the merged commit. Changing the default branch and repository visibility is not possible from this connection and must be done in GitHub settings.
- Dependency audit: all frameworks were already latest except patch releases; updated lucide-react 1.84.0, SQLAlchemy 2.1.9, uvicorn 0.55.0. All tests and the build pass afterwards.
- Wrote docs/RECOMMENDATION_DESIGN.md: content-based filtering with a Rocchio taste profile, MMR for variety, Thompson-sampling exploration from accept/dismiss/postpone, rule-based fallback under a data threshold, and a leave-one-out evaluation plan with explicit limits. No engine code yet.

## Phone access
- One process serves API and app (`backend/api/spa.py`). Real files are served as-is; extension-less unknown paths return index.html (deep links); missing files with an extension are a real 404; `/api/*` is never answered with the app. Path traversal attempts are tested. HEAD works (found by a real `curl -I` probe, not by the unit tests, and then fixed).
- Strict CSP on app pages only (no inline scripts; the theme bootstrap moved to `/theme-init.js`). Not applied to API/PDF responses so PDF viewers are unaffected.
- Service worker: caches only the app shell and hashed assets; ignores `/api/`, non-GET and cross-origin requests. The privacy test runs the real worker code in a sandbox and was mutation-checked (removing the guard makes it fail).
- Phone details: fields forced to 16px on touch devices (iOS otherwise zooms), all primary taps at least 44px, offline screen rewritten for non-developers with a working Try again.
- Verification: 60 backend + 39 frontend tests; emulated Pixel 7 and iPhone 14 against the production server (installability reported clean by Chrome, offline behaviour, Cache Storage holds 0 entries under /api, no CSP violations or console errors, no overflow). Not tested on a real device or real Tailscale.
- A test script initially re-applied the light theme on every page load and made the dark screenshot look light; fixed the script and re-verified dark mode properly.
- Housekeeping: stopped tracking `tsconfig.tsbuildinfo`.

## No login, indigo theme (owner feedback)
- First real run on the owner's machine found two things my workspace had hidden: `.gitignore` rule `models/` also ignored `backend/models`, so a fresh clone could not start (fixed in PR #6, rule anchored to `/models/`); and the pink/red theme was disliked.
- Login is now off by default: `require_user` returns an implicit `owner` user whose password hash can never verify, so nobody can sign in as it even if login is later enabled. `ATLAS_AUTH_REQUIRED=true` restores the old behaviour (all earlier auth tests still run with it on).
- Theme: Midnight Indigo tokens, gradient helpers (`bg-brand`, `text-gradient`), glow background, regenerated icons and favicon. The contrast check now also covers both gradient button ends (white label); gradient end colours were tuned to pass.
- Verified: 62 backend + 40 frontend tests, contrast check, production build, real-browser screenshots in both themes with no console errors and no password field.

## File-name fallback
- Owner's PDFs are named `Title - Author.pdf`. When the PDF has no embedded title or author, the title and author are now taken from the file name (site prefixes and a trailing `(Year)` removed). If the part after the last ` - ` does not look like a name, nothing is split, so no author is invented. Embedded metadata always wins.
- Only the owner's `.pdf.txt` text extractions were available, so covers and embedded metadata of the real books are still untested.

## 1d reader (part 1)
- Progress is one row per book with a `revision`. The client sends the last revision it saw; a mismatch returns 409 with the current state, so a phone that was offline cannot overwrite newer laptop progress. The reader shows "Go to page N / Stay here" instead of jumping unexpectedly.
- Saving is debounced (0.8 s after the page stops changing) and flushed with `keepalive` when the tab is hidden or closed. If the network is down the page is kept and retried on the next change.
- Reading never sets *Completed*. First save moves *Not started* to *Reading* and logs a status event; other statuses are left alone.
- pdf.js 6.5 (latest) is bundled; its worker is served from /assets as a module and works under the strict CSP. Pages are drawn on a canvas capped at 2x pixel density.
- Real-browser check (desktop and 390px phone, production build, 12-page test PDF): text drawn, arrow keys, jump to page, progress saved and resumed after reload, conflict banner and jump, zoom, no horizontal overflow, all tap targets at least 44px, no console errors apart from the expected 409.
- Not done on purpose: text selection layer, bookmarks, reading-time sessions, pdf.js CJK character maps (rare scripts may render with fallback fonts). Real books not yet tried.

## PostgreSQL (owner's choice)
- I first recommended staying on SQLite for a one-user app. The owner asked for a strong, full database, so Atlas moved to PostgreSQL 18 with pgvector in Docker (published image `pgvector/pgvector:pg18`, mounted at `/var/lib/postgresql` as the PostgreSQL 18 images expect, data in a named volume so it is safe on the owner's Windows-formatted project disk). Port 5433 on 127.0.0.1 to avoid clashing with a system PostgreSQL.
- Code changes were small: engine per dialect (`pool_pre_ping` for PostgreSQL), Alembic batch mode only for SQLite, case-insensitive search via `ilike` (PostgreSQL `LIKE` is case-sensitive), `psycopg 3` driver, `postgresql://` URLs rewritten to `postgresql+psycopg://`.
- Test suite runs on both: `ATLAS_TEST_DATABASE_URL=postgresql://... pytest` wipes that database per test. 74 pass on SQLite; 73 pass + 1 SQLite-only skipped on PostgreSQL 16.
- New tests found a real bug (present on SQLite too): two simultaneous uploads of the same file made the loser return 500 and delete the winner's stored PDF. The unique SHA-256 constraint now yields a clean 409 and files are never deleted by the loser.
- Backup drill findings, all fixed: restore exit code non-zero on a harmless warning aborted the file restore (now judged by row counts); two backups within one second overwrote each other (now staged and uniquely named); a backup could succeed with PDFs missing (now refused).
- First-run UX: `scripts/start.sh` writes a random database password into `.env` (git-ignored).
- Not verified: the Docker image and compose on the owner's laptop; PostgreSQL 18 and pgvector themselves.

## 1d part 2: bookmarks, text selection, reading time
- `bookmarks` (unique per book and page) and `reading_sessions` (client-made UUID `event_id`, so retries never double-count; matches ANALYTICS_PLAN) in migration 0004 (autogenerated, checked by the migrations-match-models test).
- Reading time is recorded only when ACTIVE (tab visible + activity in the last 60 s; session ends after 5 idle minutes), by `ActiveTimer` (pure logic, unit-tested with a fake clock). The server does not trust the client: a new session may claim at most 30 s, and later reports may grow by at most the real elapsed time + 5 s, never decrease. Tested with absurd values.
- Text layer: pdf.js `TextLayer` over the canvas with only the text-layer CSS copied from pdf.js (no global styles). Checked in a real browser: text selects, and its position relative to the page is identical at two zoom levels.
- Bug found by testing in a real browser and fixed: the "save on close" handler was wired to `pagehide` but checked `visibilityState === "hidden"`, which is still "visible" during pagehide, so the last seconds of time and the last page were lost on a full navigation. This also affected the page-progress save from the first reader version. After the fix: an 8 s visit closed by navigation saves exactly 8 s; a hidden tab saves 0 s.
- Deleting a book deletes its bookmarks and reading sessions (needed by the foreign keys); that history is lost with the book.
- Phone layout: zoom buttons moved to the bottom bar so the title keeps room next to Fit, Bookmark and Bookmarks list; all tap targets 44 px or larger, no horizontal scroll, no console errors.
- Not done: bookmark labels cannot be edited in the UI yet (the API supports them); no highlights or notes (Phase 2); `progress_events` (per-page-change log) not added yet.

## 1e: Home with real data + Aurora redesign
- New look from the owner's mockup and artwork: Aurora tokens (indigo, violet gradient), Poppins + Inter, glass cards, fixed background art, gradient-pill active nav, sun/moon toggle. Contrast check passes in both themes.
- Sidebar has three states (full, icon rail, hidden) saved in the browser; unbuilt screens show a "Soon" chip. The Home page no longer pretends: "Ask AI" is disabled, and there is no bell or avatar.
- `GET /api/dashboard?tz=<IANA zone>`: continue-reading (latest progress on a non-completed book), today's active seconds, streak (consecutive local days with at least 60 active seconds; counts from yesterday if nothing yet today), books in progress, 8 newest books. Unknown zone gives 422. Four new tests, including a streak across Dhaka local days.
- Checked in a real browser (production build) at 1280 px and 390 px, dark and light: no console errors, no horizontal overflow. One overflow found on the phone (Continue card too wide) and fixed with `min-w-0`.
- Test counts: backend 83 (SQLite) and 82 + 1 skipped (PostgreSQL 16); frontend 55.
- Note: a sandbox reset lost the first attempt at this redesign before it was committed; this is a rebuild.
- Not verified: the real phone, Docker, and the owner's own PDFs.

## Performance pass
- See `docs/PERFORMANCE.md` for what changed and the before/after numbers. Main JavaScript 780 kB to 308 kB; second visit to Library 142 ms to 41 ms; back from a book 119 ms to 18 ms (80 ms simulated network delay).
- Chose a small in-memory cache (about 50 lines, unit-tested) over adding TanStack Query: no extra dependency, nothing is kept on disk, and invalidation is simple (any write empties it).
- Measuring first changed the plan: on localhost everything was already fast, so numbers were taken with added latency, which is what a phone over Tailscale experiences. A first version of the timing script was wrong (it waited an extra 50 ms and mis-timed the back button); it was fixed before any conclusion was drawn.
- Checked in a real browser: Reader still opens, draws page 1 with its text layer, and turns to page 2 with no console errors after code splitting; phone and desktop screens show no overflow.

## Phone app colours
- App icon, favicon, theme colour and splash colour moved to the Aurora palette (violet gradient icon, deep indigo `#0b0a2b` splash/toolbar). Icons are regenerated by `scripts/make_icons.py`. On a phone that already installed the app, remove it and add it again to see the new icon.

## Phase 2a: Notes
- Tables `notes`, `tags`, `note_tags`, `note_events` (migration 0005, up and down tested on SQLite and PostgreSQL). API: list/search, create, edit with a revision check (409 returns the newer copy), trash, restore, erase, tags. 12 new backend tests.
- Markdown editor with live preview (react-markdown: raw HTML is never rendered), autosave 0.8 s after typing stops, saved on page close with a request that survives the page closing, conflict dialog (keep mine / use the other version), tags, book and page link that opens the reader at that page (`/read/:id?page=N`).
- Decisions applied from the owner's answers: Markdown editor, notes kept when a book is deleted (title and page remembered), notes before highlights.
- A deviation from the design doc: search is a case-insensitive "contains every word" match, not PostgreSQL full-text search. It is exact and fine for personal volumes; ranked full-text search stays in step 2c.
- Bugs found by testing and fixed: searching for "%" matched every note (wildcards now escaped); a note from a deleted book could not be edited (place fields are only validated when changed); the editor could lose the last words if the tab closed within 0.8 s (now saved with keepalive).
- Bug from the earlier speed pass, found here and fixed: replies of "204 No content" (all deletes) did not empty the in-memory cache, so a deleted item could briefly reappear from memory. Regression test added.
- Real-browser check (production build, real backend): create from the reader, reload, search, tag filter, trash and restore, delete the book and keep the note, phone layout (no overflow, tap targets 44 px or more), no console errors.
- Not built yet: highlights (2b), full-text ranking and export (2c), a "Recent notes" card on Home.

## Deployment step 1: PDFs stay on the device
- New add-book flow in the browser: the file's SHA-256, page count, title, author and a small cover are read with pdf.js on the device. The PDF is stored in the browser's Origin Private File System under its fingerprint, and the server receives only the details and cover (`POST /api/books/register`). Browsers without OPFS fall back to the old upload.
- The reader opens the copy on this device first, then the server's copy for books added before this change. A device without the file shows "Add the PDF on this device"; it checks the fingerprint, so a different file is refused. Notes, bookmarks and progress work either way.
- Deleting a book also removes this device's copy. Deleting a device-only book never touches the server's books folder (tested).
- Tests: 4 new backend tests (register, duplicate, bad input, bad cover, login required). Real-browser check: import, duplicate refused, reader makes no `/file` request, a second browser profile is asked for the PDF, a wrong file is rejected, the right file opens, delete clears device storage.
- Honest limit: a browser may clear stored PDFs when the device is low on space. The app asks for persistent storage, and only the PDF is ever lost, never notes or progress. Keep your original files.

## Local-first step 1: uids and a change log (server)
- Books, notes and bookmarks each get a `uid` (UUID) next to their number id; numbers and links are unchanged (the owner chose not to change links). Migration 0006 gives every existing row its own uid and logs each once, so a new device can fetch everything. Up, down and up again tested with existing data on SQLite and PostgreSQL.
- New `change_log` table (`seq`, entity, uid, op, time). A hook before every database flush records creates, edits and deletes of books, notes and bookmarks in the same transaction, so a rolled-back change leaves no log row and no code path can forget to log. Moving a note to the trash is an edit; deleting a book also logs the notes that lost their book.
- 7 new tests (106 on SQLite; 105 passed and 1 skipped on PostgreSQL).
- Not yet: sync push and pull (step 2), progress and reading sessions in the log (step 2).

## Local-first step 2: sync push and pull (server)
- `GET /api/sync/pull?after=N` returns the current state of everything that changed after N (once per item, oldest first, with a cursor and a `more` flag). Erased items arrive as deletes.
- `POST /api/sync/push` applies up to 200 changes. Every change has an id; a retried push gets the original answer back (new table `applied_changes`, migration 0007), and a change and its record commit together. A refused change changes nothing and never blocks the rest.
- Rules, each covered by tests: note edited on two devices keeps the newer text and saves the other as a "Conflict copy"; edit beats delete in both directions; erase only removes a note that is in the trash; bookmark delete beats an older add of the same bookmark and two devices bookmarking one page keep one; book details merge field by field (a field changed on both sides keeps the first to arrive, and the device is told). Book edits use the same validation as the edit page.
- 23 new tests (129 on SQLite; 128 passed and 1 skipped on PostgreSQL).
- Deviation from the design: book fields use first-to-arrive instead of newest-wins (no clocks or per-field history needed). Documented in `docs/LOCAL_FIRST_DESIGN.md`.
- Not yet: reading progress and reading sessions in sync (step 2b), the browser side (step 3).

## Docker and deployment files
- `Dockerfile` (web app built in one stage, server in a small non-root image, tables updated on start, healthcheck), `.dockerignore`, an optional `app` service in `docker-compose.yml`, and `render.yaml` (free web service in Singapore, `checksPass` auto-deploy, `ATLAS_DATABASE_URL` typed in by the owner, setup key generated by Render).
- **Security fix found while preparing:** the first-run `/api/auth/setup` was open to whoever arrived first. New `ATLAS_SETUP_TOKEN` is required for setup when set (constant-time compare, rate limited), and `ATLAS_PUBLIC=true` makes the server refuse to start without login and a setup key, forces secure cookies and turns off server-side PDF uploads. The setup page shows a "Setup key" box when needed. 12 new tests (141 in total on SQLite).
- CI now also runs on pushes to `setup/init` (so Render's `checksPass` has checks to wait for) and has a 6th job that builds the image, proves a public server without a key refuses to start, and that the running container serves the app, protects the API and rejects setup without the key.
- Verified here: the exact start command natively in public mode (refusal, health, app, 401, setup 403 then 201, Secure cookie). Not verified here: the image build itself (Docker Hub is blocked in this sandbox); CI does it.
- `docs/DEPLOYMENT.md` has the one-time click-by-click steps. Deployment waits for covers to move into the database.

## Covers move into the database
- New table `book_covers` (migration 0008). New books (browser import and the old upload) keep their cover picture in the database, so a host with no permanent disk, such as Render free, loses nothing on restart. `book_files.cover_name` stays as the "has a cover" marker, so the API and sync are unchanged.
- `GET /api/books/{id}/cover` serves from the database with `Cache-Control: private, max-age=86400` and an ETag; a browser that already has the picture gets a 304 with no body.
- Covers saved on disk before this change are still shown: the first view reads the file and copies it into the database. Deleting a book removes its cover row.
- 5 new tests (covers survive a wiped disk, ETag and 304, legacy disk cover moved in, no-cover 404, delete cleans up, migration up/down/up). 145 on SQLite; 144 passed and 1 skipped on PostgreSQL. Real-browser check: imported a PDF, the Library cover rendered (360 x 509) with the covers folder empty and no console errors.

## Supabase, PostgreSQL only
- The live database is a Supabase project in Singapore (PostgreSQL 17). Render cannot make IPv6 connections and Supabase's direct address is IPv6-only on the free plan, so the app uses the **session pooler** address (port 5432). Documented in `docs/DEPLOYMENT.md`.
- `ATLAS_PUBLIC=true` now also refuses to start unless `ATLAS_DATABASE_URL` is a PostgreSQL address (no silent fall back to SQLite on a wiped disk). 6 new tests.
- CI backend jobs now run on PostgreSQL 17 (the same version as the live database) for Python 3.12 and 3.13; the SQLite job is gone. The public-server tests run only on PostgreSQL. 149 passed, 1 skipped locally on PostgreSQL 16.
