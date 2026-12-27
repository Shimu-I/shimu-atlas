import type { Book } from "./books";

export const NO_CATEGORY = "Not sorted yet";

export interface Shelf { name: string; books: Book[] }

/** Groups books into one shelf per category (biggest first, "not sorted" last); books are sorted by title. */
export function groupShelves(books: Book[], query = ""): Shelf[] {
  const q = query.trim().toLowerCase();
  const hit = (b: Book) => !q || [b.title, b.publisher ?? "", b.category ?? "", ...b.authors].some((t) => t.toLowerCase().includes(q));
  const map = new Map<string, Book[]>();
  for (const b of books.filter(hit)) {
    const key = b.category?.trim() || NO_CATEGORY;
    map.set(key, [...(map.get(key) ?? []), b]);
  }
  return [...map.entries()]
    .map(([name, list]) => ({ name, books: list.sort((a, b) => a.title.localeCompare(b.title)) }))
    .sort((a, b) => (a.name === NO_CATEGORY ? 1 : b.name === NO_CATEGORY ? -1 : b.books.length - a.books.length || a.name.localeCompare(b.name)));
}

/** First comma/"and"-free author line for a tile: "A", "A & B", or "A & 2 more". */
export function authorLine(authors: string[]): string {
  if (authors.length === 0) return "";
  if (authors.length === 1) return authors[0];
  if (authors.length === 2) return `${authors[0]} & ${authors[1]}`;
  return `${authors[0]} & ${authors.length - 1} more`;
}

/** Splits "Anjanava Biswas, Wrick Talukdar" into names; empty pieces are dropped. */
export function parseAuthors(text: string): string[] {
  return text.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean).slice(0, 10);
}
