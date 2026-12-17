import { api } from "../../lib/api";
import { useCached } from "../../lib/cache";
import type { BookPage } from "../../lib/books";

export interface ListParams { q: string; status: string; category: string; sort: string; order: string; page: number }
export const PAGE_SIZE = 24;

export function toQuery(p: ListParams): string {
  const qs = new URLSearchParams();
  if (p.q.trim()) qs.set("q", p.q.trim());
  if (p.status) qs.set("status", p.status);
  if (p.category) qs.set("category", p.category);
  qs.set("sort", p.sort);
  qs.set("order", p.order);
  qs.set("page", String(p.page));
  qs.set("page_size", String(PAGE_SIZE));
  return qs.toString();
}

/** Loads one page of books. Pages you have seen show instantly and refresh in the background. */
export function useBookList(params: ListParams, reloadKey: number) {
  const key = bookListKey(params);
  return useCached<BookPage>(key, () => api<BookPage>(key), reloadKey);
}

export const bookListKey = (p: ListParams) => `/api/books?${toQuery(p)}`;
export const DEFAULT_LIST: ListParams = { q: "", status: "", category: "", sort: "title", order: "asc", page: 1 };
