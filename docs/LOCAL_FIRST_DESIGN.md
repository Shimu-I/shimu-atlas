# Local-first design: instant on every device, free hosting

Status: **approved. Steps 1 and 2 (uids, change log, sync push and pull for notes, bookmarks and book details) are built; the rest are not.**

## Why

The hosted plan (Render + Neon, both free) sleeps when idle: Render takes about
a minute to wake and Neon suspends after 5 minutes. If every screen waits for
the server, the first open after a quiet spell feels broken. Local-first removes
the wait instead of hiding it.

**Rule: the screen never waits for the network.** Every read and write goes to a
database on the device. A background sync copies changes to the server and
brings in changes from other devices. If the server is asleep or offline, the
app keeps working and syncs when it wakes.

## What lives where

| Data | On each device | On the server |
|---|---|---|
| PDF files | yes (OPFS, already built) | never |
| Books (details, cover) | yes | yes (copy and backup) |
| Notes, tags | yes | yes |
| Bookmarks, progress | yes | yes |
| Reading sessions | yes (until synced) | yes |

The server stays the shared meeting point and the backup. A new or wiped device
fills itself from the server, except for PDFs, which the owner adds again.

## How sync works (kept simple on purpose)

* **Local database:** IndexedDB (built into every browser, free). One small
  library (`idb`, MIT licence) for a cleaner API.
* **Ids made on the device:** each book, note and bookmark gets a UUID when it
  is created, so creating things offline never clashes. The server adds a
  `uid` column next to the existing number id; old data gets UIDs in a migration.
* **Outbox:** every change is also written to a queue. The sync engine sends the
  queue when online, retries with back-off, and never sends the same change
  twice in effect (each change has its own id).
* **Server change log:** every create, edit and delete on the server gets an
  increasing number. A device asks "what changed after number N?" and applies
  the answer. Deletes are kept as markers so they reach other devices.
* **Pull and push:** `POST /api/sync/push` and `GET /api/sync/pull?after=N`.
  Both need the owner login.
* **When it syncs:** on open, when the app comes back to the foreground, when
  the network returns, and a few seconds after a change.

## Conflicts (nothing typed is ever silently lost)

| Data | Rule |
|---|---|
| Note edited on two devices | Newer edit wins; the other version is kept as a copy titled "Conflict copy" so no text is lost. |
| Book details | Merged field by field. A field changed on one side is taken. A field changed differently on both sides keeps the value that reached the server first, and the device is told which. (Built this way, instead of "newest wins", because it needs no clocks and no per-field history.) |
| Reading progress | The furthest-read position from the latest session wins; the user is shown "You were on page N on another device" as today. |
| Bookmarks | Union of both; a delete beats an older add. |
| Reading sessions | Append only, so they never conflict. |
| Delete versus edit | The edit wins and the item is restored; deleting is the weaker action. |

## What the user sees

* A small status near the profile: **Synced**, **Syncing…**, **Offline, changes saved on this device**, **Server waking up**.
* No spinners on normal screens: lists and pages open from the local database.
* A "Sync now" button in Settings, and a count of changes waiting to sync.

## Free-only check

IndexedDB, OPFS and service workers are part of the browser. Hosting stays on
the free Render and Neon plans. No paid service or API is added.

## Honest limits

1. **Not magic:** the first load on a brand-new device still needs the server.
   After that everything is local.
2. **Browser storage can be cleared** if a device runs very low on space. The
   server copy restores notes, progress and details. Only PDFs must be re-added.
3. **Sync needs the owner login** and the hosted server, so hosting comes after
   the sync code, and sync is tested first against a local server.
4. **I cannot promise zero bugs.** I can promise automated tests for every rule
   above, a real-browser test with the network switched off and with a sleeping
   server, and CI before every merge.

## Measurable goals

* With the server stopped, open Home, Library, a book, the reader and Notes,
  create and edit a note: all work, none shows a loading wait over 100 ms.
* Start the server again: changes appear on a second browser profile within
  seconds, and nothing is duplicated or lost.
* Two profiles edit the same note offline, then reconnect: both versions kept.

## Build steps (each its own PR, each needs approval to push)

1. **Server:** `uid` columns and a change log (migration up and down, tests on
   SQLite and PostgreSQL).
2. **Server:** sync push and pull with conflict rules (unit tests for every rule). **Built for notes, bookmarks and book details.** Reading progress and reading sessions follow in step 2b. Adding a book still goes through `/api/books/register` (needs the server); adding books while offline is handled in step 5.
3. **Browser:** local database and sync engine, tested against a fake server.
4. **Notes** moved to local-first (the first real screen, end-to-end test).
5. **Books, progress, bookmarks and reading time** moved over.
6. **Sync status, Settings and conflict screens.**
7. **Offline and sleeping-server tests** in a real browser, plus the speed
   measurements above, recorded in `docs/PERFORMANCE.md`.
8. Then hosting: owner login, Render and Neon files, deploy workflow
   (steps 2 to 6 of `DEPLOYMENT_DESIGN.md`).

## Decision made: links do not change

Existing number links such as `/read/3` and `/notes/5` keep working everywhere.
Each item also gets a hidden UUID (`uid`) that devices use to recognise it. An
item created while offline has no number yet, so it opens at a temporary link
(for example `/notes/u-<uid>`) and moves to its number link once synced.
