import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Library as LibraryIcon, Plus, SearchX } from "lucide-react";
import { api } from "../lib/api";
import type { CategoryCount } from "../lib/books";
import { PageHeader } from "../components/ui/PageHeader";
import { EmptyState } from "../components/ui/EmptyState";
import { Button } from "../components/ui/Button";
import { BookCard, BookRow } from "../features/library/BookCard";
import { LibraryToolbar, type View } from "../features/library/LibraryToolbar";
import { AddBookDialog } from "../features/library/AddBookDialog";
import { PAGE_SIZE, useBookList } from "../features/library/useBookList";

function loadView(): View {
  try { return localStorage.getItem("atlas-library-view") === "list" ? "list" : "grid"; } catch { return "grid"; }
}

export function LibraryPage() {
  const [sp, setSp] = useSearchParams();
  const get = (k: string, d = "") => sp.get(k) ?? d;
  const status = get("status"), category = get("category"), sort = get("sort", "title"), order = get("order", "asc");
  const page = Math.max(1, Number(get("page", "1")) || 1);
  const urlQ = get("q");

  const [q, setQ] = useState(urlQ);          // what is typed
  const [view, setView] = useState<View>(loadView);
  const [adding, setAdding] = useState(false);
  const [reload, setReload] = useState(0);
  const [categories, setCategories] = useState<CategoryCount[]>([]);

  const update = (changes: Record<string, string>, resetPage = true) => {
    const next = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(changes)) (v ? next.set(k, v) : next.delete(k));
    if (resetPage) next.delete("page");
    setSp(next, { replace: true });
  };

  // Debounce typing into the URL so each keystroke does not hit the server.
  useEffect(() => {
    if (q === urlQ) return;
    const t = setTimeout(() => update({ q }), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  useEffect(() => { api<CategoryCount[]>("/api/categories").then(setCategories).catch(() => setCategories([])); }, [reload]);

  const { data, loading, error } = useBookList({ q: urlQ, status, category, sort, order, page }, reload);
  const filtered = Boolean(urlQ || status || category);
  const total = data?.total ?? 0;
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const setViewPersist = (v: View) => { setView(v); try { localStorage.setItem("atlas-library-view", v); } catch { /* ignore */ } };

  return (
    <>
      <PageHeader
        title="My Library"
        subtitle="Your books, in one place."
        crumbs={[{ label: "Atlas", to: "/" }, { label: "My Library" }]}
        actions={<Button variant="primary" onClick={() => setAdding(true)}><Plus aria-hidden size={16} />Add books</Button>}
      />
      <LibraryToolbar
        q={q} onQ={setQ}
        status={status} onStatus={(v) => update({ status: v })}
        category={category} onCategory={(v) => update({ category: v })}
        sort={sort} order={order} onSort={(s, o) => update({ sort: s, order: o })}
        categories={categories} view={view} onView={setViewPersist}
      />

      {error && (
        <div role="alert" className="rounded-panel border border-danger p-4 text-sm">
          <p className="text-danger">{error}</p>
          <Button className="mt-3" onClick={() => setReload((n) => n + 1)}>Try again</Button>
        </div>
      )}
      {!error && loading && !data && <p role="status" className="text-muted">Loading your books…</p>}

      {!error && data && total === 0 && (filtered
        ? <EmptyState icon={SearchX} title="No books match"
            action={<Button onClick={() => { setQ(""); setSp(new URLSearchParams(), { replace: true }); }}>Clear search and filters</Button>}>
            Try a different search or remove a filter.
          </EmptyState>
        : <EmptyState icon={LibraryIcon} title="Your library is empty"
            action={<Button variant="primary" onClick={() => setAdding(true)}><Plus aria-hidden size={16} />Add your first book</Button>}>
            Upload a PDF and Atlas reads its title, author and page count from the file.
          </EmptyState>)}

      {!error && data && total > 0 && (
        <>
          <p className="mb-3 text-sm text-muted" aria-live="polite">
            {total} {total === 1 ? "book" : "books"}{filtered ? " found" : ""}
          </p>
          {view === "grid"
            ? <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">{data.items.map((b) => <BookCard key={b.id} book={b} />)}</ul>
            : <ul className="flex flex-col gap-2">{data.items.map((b) => <BookRow key={b.id} book={b} />)}</ul>}
          {lastPage > 1 && (
            <nav aria-label="Pagination" className="mt-6 flex items-center justify-between">
              <Button disabled={page <= 1} onClick={() => update({ page: String(page - 1) }, false)}>Previous</Button>
              <span className="text-sm text-muted">Page {page} of {lastPage}</span>
              <Button disabled={page >= lastPage} onClick={() => update({ page: String(page + 1) }, false)}>Next</Button>
            </nav>
          )}
        </>
      )}

      <AddBookDialog open={adding} onClose={() => setAdding(false)} onAdded={() => setReload((n) => n + 1)} />
    </>
  );
}
