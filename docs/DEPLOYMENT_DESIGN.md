# Deployment design: hosted app, PDFs stay on each device

Status: **approved. Step 1 (PDFs stored on the device) is built; steps 2 to 6 are not.**

## Goal

Use Shimu Atlas from the laptop and the phone as an installed app. Your
notes, progress and book list are the same on both. PDF files stay on the
device you added them on, so the hosted app stores no books.

## Decisions (from you)

| Topic | Choice |
|---|---|
| Shared data | Free hosted PostgreSQL (Neon) |
| Sign-in | One owner login, stays signed in on each device |
| Backend host | Render free web service (no card) |
| Phone app | Installable web app (PWA) |

## Architecture

```
 laptop browser ──┐                       ┌─ Static frontend (CDN)
                  ├── HTTPS ──► FastAPI ──┤
 phone  browser ──┘            (Render)   └─ Neon PostgreSQL
   │                                          notes, progress, tags,
   └─ PDF files: browser OPFS, per device      bookmarks, covers (small)
```

* **Server never receives a PDF.** The browser reads the file, computes its
  SHA-256, reads title, author and page count, renders the cover with pdf.js,
  and sends only that small metadata and a thumbnail.
* **Book identity is the SHA-256.** The same book added on laptop and phone
  becomes one book. Each device holds its own copy.
* **A device without the file** shows the book with "Add the PDF on this
  device". Notes, bookmarks and progress still sync.
* **Local storage:** the Origin Private File System (OPFS). It lives in the
  browser profile, not in a visible folder. Keep your original files.

## Facts checked (December 2026)

* **Neon Free:** 1 GB per project, 100 CU-hours a month, compute suspends
  after 5 minutes idle and this cannot be turned off. Data is not deleted by
  these limits. Cold-start time and pgvector support were not stated on the page.
  ([Neon free plan limits](https://neon.com/faqs/free-plan-limits-and-quotas))
* **Render Free:** spins down after 15 minutes without traffic and takes about
  a minute to wake; no card needed. Local files are lost on spin-down.
  ([Gregale comparison](https://gregale.dev/articles/free-backend-hosting-tiers-compared),
  a vendor of a competing product, so verify on Render's own pricing page.)
* **Browser storage:** OPFS counts toward the per-origin quota (Chrome up to
  60% of disk, Safari about 60%). Under disk pressure the least recently used
  origin is evicted whole unless it has persistent storage. Safari can delete
  script-created data after 7 days of browser use without interaction. A site
  added to the Home Screen uses the same quota.
  ([MDN: storage quotas and eviction](https://developer.mozilla.org/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria))

## Honest trade-offs

1. **Slow first open.** Render sleeping plus Neon suspending can make the first
   request after a quiet spell take a minute or more. Mitigation: the frontend
   cache already shows the last data instantly, and a free uptime ping can keep
   Render awake (a workaround, not a guarantee). The no-card choice trades
   speed for cost; Fly.io would be faster.
2. **Phone PDFs can be lost.** The browser may evict stored PDFs if the phone
   is short on space or the app is unused. We ask for persistent storage and
   show a clear "re-add this PDF" prompt. Only the file is lost, never notes.
3. **Public app, private data.** The owner login protects it. The password is
   hashed with Argon2, the session cookie is HttpOnly and Secure, login is
   rate limited, and secrets live only in host settings, never in Git.
4. **Server-side features change.** PDF text for search and the future AI
   assistant cannot be read on the server. Page text would be extracted in the
   browser. Decided later, in Phase 3.
5. **Laptop and Tailscale mode** stays as a fallback for self-hosting.

## CI/CD

* **CI:** unchanged, five checks on every PR.
* **CD:** on merge to `main`, after CI passes, run Alembic migrations on Neon
  and deploy the backend to Render; the frontend goes to a static host.
* **Secrets** (database URL, deploy hook) are set by you in GitHub and Render
  settings. I cannot create these accounts and will never commit a secret.

## Build steps (each is a separate PR, each needs your approval to push)

1. Client-side PDF import: SHA-256, metadata, cover and OPFS storage in the
   browser, with a device-local reader. Works with the current server.
2. Metadata-only API: books without a server PDF, `has file on this device`.
3. Owner login with persistent session, switched on for hosted use.
4. Render and Neon configuration, `render.yaml`, migration on deploy.
5. CD workflow and a deployment guide with your click-by-click setup steps.
6. Phone install checks and real-device test.

## Open questions

* Static frontend host: Render static site (same account) or Cloudflare Pages.
  Default: Render static site, one account to manage.
* Is a keep-awake ping acceptable?
