# Performance

Goal: the app should feel instant on the laptop and still be quick on a phone over Tailscale, where every request costs real time.

## What was done
- **Code splitting.** Home is in the main file; Library, Book page, Settings and the Reader are separate files loaded on first use. The PDF engine lives only in the Reader file. Main JavaScript went from 780 kB (239 kB compressed) to 308 kB (98 kB compressed).
- **Show now, refresh quietly.** `frontend/src/lib/cache.ts` remembers GET responses in memory. A page you have seen opens at once from memory and refreshes in the background. The cache is never written to disk, is emptied on sign-out, and any save, upload, delete or reading-progress update empties it, so you never see data you just changed. A response requested before a change is thrown away rather than stored.
- **Preload on hover.** Pointing at (or focusing, or first touching) a nav link, book card or the Continue card loads that screen's code and data first. The reader code is also loaded quietly in idle time while Home shows a book in progress.
- **Placeholders.** Grey shapes in the layout of the real page replace "Loading…", so nothing jumps.
- **Soft transitions.** A short cross-fade between main screens using the browser's View Transitions (switched off for people who prefer reduced motion; browsers without support just switch).
- **Next PDF page warm-up.** After a page is drawn, the next one is parsed in the background.
- Already fine: covers are cached by the browser for a day and use ETags; the library is paginated (24 per page), so no list virtualisation is needed.

## Measured (headless Chromium, production build, 60 books, 80 ms added to every API call, median of 7 runs)
| Action | Before | After |
|---|---|---|
| Open Library the second time | 142 ms | 41 ms |
| Back from a book to Library | 119 ms | 18 ms |
| First visit to Library | 163 ms | 120 ms |
| Library to a book | 145 ms | 103 ms |

Not measured: a real phone over Tailscale, and the benefit of the next-page warm-up on a very large PDF.

## Known limits
- First visits are still bounded by the network; preloading only helps once you hover.
- The language model for the AI assistant (Phase 3) will be the slowest part of the app on a laptop without a GPU. That decision is still open.
