# Phase 2: Notes and Highlights (design, for approval)

Status: **approved by the owner (Dec 2026); step 2a (notes) is built, 2b (highlights) is next.** Decisions: Markdown editor with live preview; when a book is deleted its notes are kept (marked with the old book title) and its highlights are deleted; notes first, then highlights; four highlight colours.

## Goal
Write notes while you read, highlight passages in the PDF, and find everything again later by book, page, tag or search. It must work on the phone, and it must never lose what you wrote.

## What you will be able to do
1. **Highlight** selected text in the reader (colours optional) and see it on the page every time you return.
2. **Add a note** to a highlight, to a page, or to a whole book. Standalone notes are allowed too.
3. **Jump back**: every note and highlight remembers its book and page; one click opens the reader at that page.
4. **Organise**: tags, a Notes screen (newest first, filter by book or tag), and search across all note text.
5. **Own your data**: export all notes to Markdown files at any time. Notes are included in the existing backup.

## Scope, in build order
| Step | What | Why this order |
|------|------|----------------|
| 2a | Notes: create, edit, delete (with undo), tags, link to book and page, Notes screen, "Recent notes" on Home | The core value, and no PDF geometry needed |
| 2b | Highlights in the reader, with an optional note on each | Needs careful geometry work; builds on 2a |
| 2c | Search across notes and highlights, Markdown export, notes in global search (Ctrl K) | Needs data to search |
Each step is its own branch and pull request, tested before the next starts.

## Design decisions (with reasons)
- **Editor: plain Markdown with a live preview.** Fast, works well on phones, no heavy editor library, and your notes stay readable as text forever. A rich-text editor (bold buttons, tables) is bigger and harder to export cleanly. Can be added later without changing stored data.
- **Autosave with a safety check.** Notes save a moment after you stop typing. Each note has a revision number (same idea as reading progress): if the phone and laptop both edit the same note, the older save is refused and you are asked, so nothing is silently overwritten.
- **Delete is undoable.** Deleting a note moves it to a trash for 30 days; permanent deletion is a deliberate second step.
- **Highlights store geometry, not a copy of the PDF.** Each highlight keeps the page, the selected text and its rectangles as fractions of the page size (so they stay correct at any zoom and screen size). The PDF file is never modified.
- **Your writing is never mixed with generated text.** Notes have an `origin` field (`user` now; `ai_generated` arrives with Phase 3), and AI text is never saved over a note of yours.
- **Search uses PostgreSQL's built-in full-text search.** No extra service. (Meaning-based search arrives with the AI phase.)
- **Private, local, no AI needed.** Notes and highlights never call the AI layer.

## Data model (new tables, one migration per step)
```
notes
  id, title (optional), body_markdown, origin ('user'), book_id (nullable), page (nullable),
  highlight_id (nullable), revision, created_at, updated_at, deleted_at (trash)
tags            id, name (unique, case-insensitive)
note_tags       note_id, tag_id
highlights      id, book_id, page, text, rects (list of x, y, w, h as 0..1 fractions), colour, created_at
note_events     id, note_id, kind (created | edited | deleted | restored), at      -- feeds Analytics from day one
```
Rules enforced by the database and tests: a note may exist without a book; a highlight must have one; page numbers must be inside the book's page count; tags are unique ignoring case.

## API (sketch)
`GET/POST /api/notes`, `GET/PATCH/DELETE /api/notes/{id}` (PATCH needs the current revision; 409 returns the newer copy), `POST /api/notes/{id}/restore`, `GET /api/tags`, `GET/POST /api/books/{id}/highlights`, `DELETE /api/highlights/{id}`, `GET /api/notes/export` (zip of Markdown files).

## Screens
- **My Notes** (replaces the "Soon" placeholder): list with search, filters (book, tag), and a note editor with preview; phone layout is one column.
- **Reader**: highlight button on text selection (the selection toolbar), a notes panel for the current page, highlights drawn as translucent overlays above the text layer.
- **Book page**: counts of notes and highlights for the book.
- **Home**: "Recent notes" card using real notes only.

## Testing plan
- Backend: CRUD, revision conflicts, trash and restore, tag uniqueness, page bounds, search ranking, export contents, migrations up and down on SQLite and PostgreSQL, deleting a book.
- Frontend: editor autosave and conflict dialog, tag input, notes list filters, highlight creation from a text selection, overlay position at two zoom levels.
- Real browser: highlight a passage, reload, confirm it is in the same place; phone size; no horizontal scroll; tap targets 44 px or more.

## Risks
- **Highlight alignment** across zoom levels and PDFs with unusual text layout. Mitigation: fractions of page size, checked in a real browser at several zooms, and the text is stored too so a highlight can always be found by text.
- **Scanned PDFs** have no selectable text, so cannot be highlighted. Page notes still work.
- **Phone selection** is fiddly on touch screens; tested in emulation, needs your real phone.

## Decisions (answered)
1. Editor: Markdown with live preview.
2. Deleting a book keeps its notes (they show the old title) and deletes its highlights.
3. Build order: notes first, then highlights.
4. Highlight colours: four (yellow, green, blue, pink).
