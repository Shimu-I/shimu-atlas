import { useEffect, useState } from "react";
import { api } from "../../lib/api";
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

/** Loads one page of books. Stale responses are cancelled so fast typing cannot show old results. */
export function useBookList(params: ListParams, reloadKey: number) {
  const [state, setState] = useState<{ data?: BookPage; loading: boolean; error?: string }>({ loading: true });
  const qs = toQuery(params);

  useEffect(() => {
    const ctrl = new AbortController();
    setState((s) => ({ ...s, loading: true, error: undefined }));
    api<BookPage>(`/api/books?${qs}`, { signal: ctrl.signal })
      .then((data) => setState({ data, loading: false }))
      .catch((e) => { if (!ctrl.signal.aborted) setState({ loading: false, error: e instanceof Error ? e.message : "Could not load books" }); });
    return () => ctrl.abort();
  }, [qs, reloadKey]);

  return state;
}
