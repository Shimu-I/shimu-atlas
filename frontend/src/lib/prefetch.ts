import { api } from "./api";
import { fetchCached } from "./cache";
import { dashboardKey, loadDashboard } from "./dashboard";
import { bookListKey, DEFAULT_LIST } from "../features/library/useBookList";
import type { Book, BookPage, CategoryCount } from "./books";
import { loadBookDetail, loadLibrary, loadNotes, loadReader, loadSettings, loadShelf } from "./lazyPages";

/** Start loading a screen's code and data before the click, so it opens instantly.
 *  Failures are ignored: this is only an optimisation. */
export function prefetch(path: string) {
  const quiet = (p: Promise<unknown>) => { p.catch(() => undefined); };
  if (path === "/") quiet(fetchCached(dashboardKey(), loadDashboard));
  else if (path === "/library") {
    quiet(loadLibrary());
    quiet(fetchCached(bookListKey(DEFAULT_LIST), () => api<BookPage>(bookListKey(DEFAULT_LIST))));
    quiet(fetchCached("/api/categories", () => api<CategoryCount[]>("/api/categories")));
  } else if (path === "/shelf") quiet(loadShelf());
  else if (path === "/settings") quiet(loadSettings());
  else if (path === "/notes") quiet(loadNotes());
  else if (path.startsWith("/library/")) {
    quiet(loadBookDetail());
    const id = path.split("/")[2];
    if (/^\d+$/.test(id)) quiet(fetchCached(`/api/books/${id}`, () => api<Book>(`/api/books/${id}`)));
  } else if (path.startsWith("/read/")) quiet(loadReader());
}

/** Spread onto a link: prefetches on hover, keyboard focus and first touch. */
export const prefetchProps = (path: string) => ({
  onMouseEnter: () => prefetch(path),
  onFocus: () => prefetch(path),
  onTouchStart: () => prefetch(path),
});
