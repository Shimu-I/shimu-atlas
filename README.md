# Shimu Atlas

*My Personal Knowledge & Research System*

A local-first personal library, PDF reader, notes system and (later) AI research assistant.
Single user, runs on your own machine, no paid APIs. Personal data (`data/`, PDFs, databases, `.env`) is git-ignored.

**Status:** Phase 1d — you can read your books inside Atlas, select text, bookmark pages, and it remembers your page and your real reading time on every device. A dashboard with real data is next (1e).
Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Database: [docs/DATABASE.md](docs/DATABASE.md). Design: [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md). Analytics plan: [docs/ANALYTICS_PLAN.md](docs/ANALYTICS_PLAN.md). Recommendation design: [docs/RECOMMENDATION_DESIGN.md](docs/RECOMMENDATION_DESIGN.md). Progress: [TASKS.md](TASKS.md), [DEVELOPMENT_LOG.md](DEVELOPMENT_LOG.md).

## Look and feel

The interface uses the **Aurora** look: deep indigo space background with the owner's glowing-book artwork, glass cards, and violet-to-blue gradients. Poppins is used for headings and Inter for the interface; the sidebar can be full, icons only, or hidden; book reading uses Source Serif 4. There is a light and a dark theme, and every text and background pairing is checked against WCAG AA (`npm run check:contrast`).

| Light | Dark |
|-------|------|
| ![Home, light theme](docs/screenshots/home-light.png) | ![Home, dark theme](docs/screenshots/home-dark.png) |

Full colour and text-pairing rules: [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md).

## What works today

- **Add books** by uploading PDFs (several at a time, or drag and drop). Atlas reads the title, author, page count and a cover from the file itself, and you can correct any detail afterwards. If a PDF has no title inside it, Atlas reads file names written as `Title - Author.pdf` (and removes download-site prefixes such as `OceanofPDF.com`).
- **No duplicate files:** every PDF is identified by its SHA-256 fingerprint, so adding the same file twice (even renamed) is refused with a link to the existing book.
- **Safe uploads:** only real PDFs are accepted (checked by content, not file name); damaged, password-protected and oversized files are rejected with a clear reason, and nothing is left behind.
- **Browse:** grid or list view, search by title or author, filter by reading status and category, sort, and paginate. Filters live in the address bar, so the back button works.
- **Book page:** edit all details, set your reading status and rating, open the PDF, or delete the book (with confirmation). A book is only ever marked *Completed* by you.
- **No login screen:** Atlas is a single-user app on your own machine, so it opens straight to Home. It listens on `127.0.0.1` only, and phone access goes through your private Tailscale network. If you ever want a password, set `ATLAS_AUTH_REQUIRED=true` in `.env`.
- **Private:** PDFs are never exposed as public files, and nothing is stored in Git.

| Library | Book page |
|---------|-----------|
| ![Library grid](docs/screenshots/library-grid.png) | ![Book details](docs/screenshots/book-details.png) |

*Screenshots use three throwaway test PDFs, not a real collection.*

- **On your phone:** the backend serves the app itself, and it installs like a native app (Android and iPhone). Reached privately through Tailscale over HTTPS. See [docs/PHONE_ACCESS.md](docs/PHONE_ACCESS.md).

- **Built-in reader:** open any book with *Start reading* / *Continue reading*. Page by page, zoom, fit to width, jump to a page, arrow keys on a keyboard, big buttons on a phone. **Select and copy text** straight from the page, **bookmark pages** (with a list to jump back), and see how long you have really read on the book page. Your page is saved automatically and the book moves to *Currently reading* the first time you read it (it is never marked *Completed* for you). If you read on your phone and later open the laptop, Atlas never overwrites the newer page: it asks whether to jump to it.

![Reader](docs/screenshots/reader.png)

- **Honest reading time:** only *active* time counts: the tab must be visible and you must have done something (turned a page, scrolled, selected text) in the last minute, and a session ends after 5 idle minutes. A book left open overnight adds nothing. The server also refuses time that grows faster than the clock.

Not built yet: highlights and notes on the text (Phase 2), a live dashboard (1e), and the career filter (careers arrive in Phase 4).

## Setup (Ubuntu)

You need Python, Node.js and **Docker** (for the PostgreSQL database; install steps in [docs/DATABASE.md](docs/DATABASE.md)).

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
bash scripts/start.sh
```

`scripts/start.sh` does everything: on the first run it creates `.env` with a random database password, starts PostgreSQL in Docker, builds the app, applies database migrations, and serves Atlas on one port.

Open http://127.0.0.1:8000/api/health, or http://127.0.0.1:8000/docs for the API explorer.
The server binds to `127.0.0.1` only. Remote access will go through Tailscale (Phase 7).

## Frontend

```bash
cd frontend && npm install
npm run dev            # http://localhost:5173 (proxies /api to the backend on :8000)
npm test               # component tests
npm run check:contrast # WCAG contrast check for the design tokens
npm run build
```

Run the backend first (above), then the frontend.

## Optional password

Login is off by default. With `ATLAS_AUTH_REQUIRED=true`, the first visit asks you to create the owner account (username 3+ chars, password 10+ chars) and later visits ask you to sign in.

## Tests

```bash
source .venv/bin/activate && python -m pytest      # backend: 83 tests (SQLite, no Docker needed)
cd frontend && npm test                          # frontend: 61 tests
```

## Your data and backups

Your database is **PostgreSQL** (in a Docker volume). Your PDFs live in `data/books/` (named by fingerprint) and covers in `data/covers/`, both git-ignored. Run `scripts/backup.sh` to save everything into `data/backups/` (database dump + PDFs + checksums, keeps the newest 14), and `scripts/restore.sh <folder>` to bring it back. Copy `data/backups/` to an external disk too. Deleting a book in the app deletes its stored copy, so keep your originals elsewhere. Details: [docs/DATABASE.md](docs/DATABASE.md).

## Troubleshooting

- **Upload says "not a PDF" or "could not be read"** — the file is damaged or not a real PDF. Re-download it, or open it in a PDF viewer to check.
- **Upload says "larger than the limit"** — raise `ATLAS_MAX_UPLOAD_MB` in `.env` (default 300).
- **Password-protected PDF** — remove the password first; Atlas cannot read encrypted files.

- **`No module named 'backend'`** — run commands from the repository root.
- **Locked out by login rate limit** — wait 5 minutes (configurable via `ATLAS_LOGIN_*`) or restart the server.
- **Database problems** — see the troubleshooting table in [docs/DATABASE.md](docs/DATABASE.md).
