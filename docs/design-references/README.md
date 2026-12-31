# Design references

Mockups supplied by the project owner (Jasmin Sultana Shimu) showing the look she wants. Kept here so we can
always return to them. They are illustrations, not screenshots of the app.

## Reader (open book)

| File | What it shows |
|------|---------------|
| `reader/cozy-reading-interface.png` | Full-screen open book on a dark wooden desk with a lamp and plant. Left rail, "Back to Library", Aa / theme / fullscreen controls. Right panels: Your Notes, Reading Settings (themes Classic / Clean / Midnight / Vintage, font size, line spacing, focus mode, sounds), Reading Insights (progress ring, reading time, bookmarks). Selected-text popup with Highlight / Note / Bookmark / Ask AI. Bottom bar: progress, time left, page arrows, "42 / 120". |
| `reader/immersive-reading-showcase.png` | Overview board: Library as books on a shelf, book detail page with a 3D cover and "Open Book", the open-book reader, settings, notes and insights panels. |

## Decisions (from the design conversation)

1. Realism: a mixture. Physical book look, with imaginative digital touches.
2. Text: fixed book layout by default, plus a customizable reading mode.
3. Opening a book: show the cover first, then let the reader open it.

Principle: do not make a PDF reader look like a book. Make a digital environment that behaves and feels like a book.

## Status

Not built yet unless listed in TASKS.md. Book mode (two-page spread with a turning leaf) is the first step.

## Physical bookshelf (My Shelf)

`shelf/physical-books-on-shelf.png` — the owner's reference for the physical-book library: every book is shown as a real object (cover, spine shading, hardcover thickness and visible page edges on the right) standing on a polished wooden shelf. Implemented in `frontend/src/features/shelf/PhysicalBook.tsx`.
