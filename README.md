# Shimu Atlas

[![CI](https://github.com/Shimu-I/shimu-atlas/actions/workflows/ci.yml/badge.svg)](https://github.com/Shimu-I/shimu-atlas/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**My Personal Knowledge & Research System.**
A private library, PDF reader and notebook for one person, built for a Computer Science / Data Science student who reads a lot.

![Home, dark theme](docs/screenshots/home-dark.png)

---

## Summary

Shimu Atlas keeps all your books, your reading progress and your notes in one calm, fast place that works on a laptop and on a phone. You add a PDF, read it inside the app, bookmark pages, write notes next to what you read, and Atlas remembers where you stopped and how long you really read.

It is a single-user app. It is yours alone, free to run, and nothing you add is ever invented or shared.

## The problem

- Books are scattered across folders, downloads and phones, with duplicates everywhere.
- Reading progress lives in different apps, so you lose your page when you switch device.
- Notes are separate from the book they came from, so they are hard to find later.
- Most tools are either paid, cluttered, or send your private files to someone else's server.

## The solution

- **One library** for every PDF, with no duplicate copies.
- **One reader** that remembers your page on every device.
- **Notes linked to a book and page**, one click from the exact spot.
- **Your PDFs stay on your own device** (laptop or phone). The server only stores small details like title, cover and progress.
- **Free to run** and designed to feel smooth, like any polished app.

---

## What you can do

### Add and organise books
Drop in one or many PDFs. Atlas reads the title, author, page count and cover from the file, and you can correct any detail. Adding the same file twice (even renamed) is refused with a link to the existing book. Browse as a grid or a list, search, filter by status or category, and sort.

| Library | Book page |
|---------|-----------|
| ![Library grid](docs/screenshots/library-grid.png) | ![Book details](docs/screenshots/book-details.png) |

### Read inside the app
Turn pages, zoom, jump to a page, select and copy text, and bookmark pages. Atlas saves your page automatically. If you read on your phone and later open the laptop, it asks before jumping, so it never overwrites a newer page.

![Reader](docs/screenshots/reader.png)

### Take notes
Write in Markdown with a live preview. Notes save as you type, can be tagged, and can be linked to a book and page. Deleted notes wait 30 days in the trash. If the same note is edited in two places, Atlas asks which version to keep instead of losing one.

![My Notes](docs/screenshots/notes.png)

### See honest reading time
Only active time counts: the page must be visible and you must have done something in the last minute. A book left open overnight adds nothing. Home shows today's reading time, your streak and what you are reading now, all from real data. A new library shows zeros, never made-up numbers.

### Look and feel
The **Aurora** design: deep indigo, violet gradients and glass cards, with light and dark themes. Every text and background colour pair is checked for readable contrast (WCAG AA).

![Home, light theme](docs/screenshots/home-light.png)

*Screenshots use throwaway test PDFs, not a real collection.*

### Use it like an app
Atlas installs on Android, iPhone and laptop like a native app (PWA).

---

## Tech stack

| Part | What we use |
|------|-------------|
| **Backend** | Python 3.12 / 3.13, FastAPI, uvicorn, SQLModel + SQLAlchemy, Alembic migrations, Pydantic settings, Argon2 (optional password) |
| **Frontend** | React 19, TypeScript, Vite, React Router 7, Tailwind CSS v4 |
| **PDF reading** | pdf.js in the browser (the server does not read your PDFs) |
| **Notes** | Markdown with react-markdown (no raw HTML, so it is safe) |
| **Fonts** | Poppins (headings), Inter (interface), Source Serif 4 (reading) |
| **Icons** | lucide-react |
| **Database** | PostgreSQL (PostgreSQL 17 on Supabase, pgvector-ready locally) |
| **PDF storage** | Your own device, using the browser's private file storage (OPFS) |
| **App install** | PWA: manifest and service worker (never caches the API) |
| **Tests** | pytest (backend), Vitest + Testing Library (frontend) |
| **Packaging** | Docker (multi-stage image, non-root user) |
| **CI / CD** | GitHub Actions (checks) and Render (auto-deploy after checks pass) |
| **Hosting** | Render (free web service) and Supabase (free PostgreSQL) |

---

## How it works

1. **You add a PDF.** Your browser reads it, works out a unique fingerprint (SHA-256) and a cover image, and keeps the PDF on your device.
2. **The server gets only small facts:** title, author, page count, cover, fingerprint, your page and reading time. Not the PDF itself.
3. **Reading** opens the copy on your device. On a second device you are asked to add the same PDF once; Atlas checks the fingerprint so it is the right file.
4. **Notes, bookmarks and progress** live in PostgreSQL. Every change is recorded in a change log, which is the base for syncing between devices.
5. **Syncing:** devices send and fetch changes safely (retries never double-apply). Newer edits win, and a conflicting text is kept as a "Conflict copy" instead of being lost.
6. **Online hosting** runs as one Docker container. A public server refuses to start unless login is on, a setup key is set, and the database is PostgreSQL. The first owner account needs the setup key, so nobody else can claim your app.
7. **CI/CD:** every pull request runs backend tests on PostgreSQL, frontend tests, a contrast check, a build, a "no private files in Git" guard, and a Docker start check. Render deploys only after all checks pass.

More detail: [Architecture](docs/ARCHITECTURE.md), [Database](docs/DATABASE.md), [Deployment](docs/DEPLOYMENT.md), [Local-first design](docs/LOCAL_FIRST_DESIGN.md), [Design system](docs/DESIGN_SYSTEM.md), [Performance](docs/PERFORMANCE.md).

---

## Limitations (honest list)

- **Free hosting sleeps.** Render's free service sleeps after 15 minutes idle and takes about a minute to wake. Supabase's free database pauses after about a week of no use (it can be resumed, and data is kept).
- **PDFs are on one device each.** If the browser clears its storage, you must add the PDF again. Keep your original files.
- **Not fully offline yet.** The "local-first" engine (working fully offline and syncing later) is designed and the server half is built, but the browser half is still in progress.
- **Progress and reading-time sync** between devices is not finished; notes, bookmarks and book details are ready on the server.
- **Highlights on the PDF page, the AI assistant, career tools, recommendations and analytics are not built yet.**
- **Single user only.** There are no shared libraries or accounts for other people.
- **Not tested yet on a real phone with a large real collection.**

## Future goals

| Phase | What | State |
|-------|------|-------|
| 1 | Library, reader, Home, phone install, Aurora design, speed pass | Built |
| 2 | Notes (built), highlights, search and export | In progress |
| 2+ | Local-first: fully offline use with background sync | In progress |
| 3 | Ask your books: search and AI answers with page citations | Planned |
| 4 | Career intelligence | Planned |
| 5 | Learning recommendations ([design](docs/RECOMMENDATION_DESIGN.md)) | Designed |
| 6 | Projects and analytics ([plan](docs/ANALYTICS_PLAN.md)) | Planned |

Task-level progress: [TASKS.md](TASKS.md) and [DEVELOPMENT_LOG.md](DEVELOPMENT_LOG.md).

---

## Run it yourself

### On your computer (Ubuntu)
You need Python, Node.js and Docker (Docker runs the PostgreSQL database; see [docs/DATABASE.md](docs/DATABASE.md)).

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
bash scripts/start.sh
```

The script creates `.env` with a random database password, starts PostgreSQL, builds the app, applies migrations and serves Atlas at http://127.0.0.1:8000 (API explorer at `/docs`). Locally there is no login screen. For phone access over a private network see [docs/PHONE_ACCESS.md](docs/PHONE_ACCESS.md).

### Frontend development
```bash
cd frontend && npm install
npm run dev            # http://localhost:5173, proxies /api to :8000
npm test               # component tests
npm run check:contrast # colour contrast check
npm run build
```

### Online (free)
Step-by-step guide for Supabase and Render: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). The database address is typed only into Render's settings and never stored in Git.

### Tests
```bash
source .venv/bin/activate && python -m pytest   # backend, needs PostgreSQL
cd frontend && npm test                         # frontend
```

### Your data and backups
PostgreSQL holds your library data. Run `scripts/backup.sh` to save a dump to `data/backups/` and `scripts/restore.sh <folder>` to restore. PDFs, `data/`, databases and `.env` are never committed to Git.

### Troubleshooting
- **"Not a PDF" or "could not be read":** the file is damaged; re-download it.
- **"Larger than the limit":** raise `ATLAS_MAX_UPLOAD_MB` in `.env`.
- **Password-protected PDF:** remove the password first.
- **`No module named 'backend'`:** run commands from the repository root.
- **Database problems:** see [docs/DATABASE.md](docs/DATABASE.md).

---

## Contributors

| Who | Role |
|-----|------|
| **Jasmin Sultana Shimu** ([@Shimu-I](https://github.com/Shimu-I)) | Project owner, idea originator and project manager. Decided what Atlas is, what it must feel like, and every priority. |
| **Claude** (AI assistant by Anthropic) | Built the software under Jasmin's direction: code, tests, CI/CD, documentation and deployment setup. |

## License

Released under the [MIT License](LICENSE). Copyright (c) 2026 Jasmin Sultana Shimu.
