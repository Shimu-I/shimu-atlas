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
