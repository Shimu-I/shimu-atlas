import { removeDeviceFile } from "../lib/deviceFiles";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { BookOpen, ExternalLink, NotebookPen, Trash2 } from "lucide-react";
import { api, ApiError } from "../lib/api";
import { fetchCached, peek, useCached } from "../lib/cache";
import { getProgress, type Progress } from "../lib/progress";
import { formatDuration, getReadingTime, type ReadingTime } from "../lib/bookmarks";
import { DIFFICULTIES, STATUSES, formatBytes, type Book, type CategoryCount } from "../lib/books";
import { PageHeader, Section } from "../components/ui/PageHeader";
import { EmptyState } from "../components/ui/EmptyState";
import { Button } from "../components/ui/Button";
import { Input } from "../components/ui/Input";
import { Select } from "../components/ui/Select";
import { Textarea } from "../components/ui/Textarea";
import { Dialog } from "../components/ui/Dialog";
import { StatusBadge } from "../components/ui/Badge";
import { useToast } from "../components/ui/Toast";
import { PageSkeleton } from "../components/ui/Skeleton";
import { BookCover } from "../features/library/BookCover";

interface Form {
  title: string; authors: string; publisher: string; edition: string; year: string; isbn: string;
  category: string; difficulty: string; physical: boolean; rating: string; status: string;
  description: string; review: string;
}

const toForm = (b: Book): Form => ({
  title: b.title, authors: b.authors.join("; "), publisher: b.publisher ?? "", edition: b.edition ?? "",
  year: b.publication_year?.toString() ?? "", isbn: b.isbn ?? "", category: b.category ?? "",
  difficulty: b.difficulty ?? "", physical: b.physical_copy, rating: b.rating?.toString() ?? "",
  status: b.reading_status, description: b.description ?? "", review: b.review ?? "",
});

const toPatch = (f: Form) => ({
  title: f.title.trim(),
  authors: f.authors.split(";").map((a) => a.trim()).filter(Boolean),
  publisher: f.publisher, edition: f.edition, isbn: f.isbn, category: f.category,
  publication_year: f.year.trim() ? Number(f.year) : null,
  difficulty: f.difficulty || null, physical_copy: f.physical,
  rating: f.rating ? Number(f.rating) : null, reading_status: f.status,
  description: f.description, review: f.review,
});

export function BookDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const bookKey = `/api/books/${id}`;
  // A book you have already seen opens instantly from memory, then refreshes quietly.
  const [book, setBook] = useState<Book | null>(() => peek<Book>(bookKey) ?? null);
  const [form, setForm] = useState<Form | null>(() => { const b = peek<Book>(bookKey); return b ? toForm(b) : null; });
  const bookRef = useRef(book);
  bookRef.current = book;
  const [loadError, setLoadError] = useState<{ status: number; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const progress = useCached<Progress | null>(`/api/books/${id}/progress`, () => getProgress(Number(id))).data ?? null;
  const readTime = useCached<ReadingTime>(`/api/books/${id}/reading-time`, () => getReadingTime(Number(id))).data ?? null;
  const categories = useCached<CategoryCount[]>("/api/categories", () => api<CategoryCount[]>("/api/categories")).data ?? [];

  const load = useCallback(() => {
    setLoadError(null);
    fetchCached(bookKey, () => api<Book>(bookKey))
      .then((b) => {
        const prev = bookRef.current;
        setBook(b);
        // Never overwrite something you are typing; only refresh an untouched form.
        setForm((f) => (!f || !prev || JSON.stringify(f) === JSON.stringify(toForm(prev)) ? toForm(b) : f));
      })
      .catch((e) => setLoadError({ status: e instanceof ApiError ? e.status : 0, message: e instanceof Error ? e.message : "Could not load this book" }));
  }, [id, bookKey]);
  useEffect(load, [load]);

  if (loadError) {
    return (
      <>
        <PageHeader title="Book" crumbs={[{ label: "Atlas", to: "/" }, { label: "My Library", to: "/library" }, { label: "Book" }]} />
        <EmptyState title={loadError.status === 404 ? "Book not found" : "Could not load this book"}
          action={loadError.status === 404
            ? <Button onClick={() => navigate("/library")}>Back to My Library</Button>
            : <Button onClick={load}>Try again</Button>}>
          {loadError.status === 404 ? "It may have been deleted." : loadError.message}
        </EmptyState>
      </>
    );
  }
  if (!book || !form) return <PageSkeleton />;

  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(book));
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm({ ...form, [k]: v });

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!form || !form.title.trim()) { setFormError("Title cannot be empty."); return; }
    setSaving(true); setFormError("");
    try {
      const updated = await api<Book>(`/api/books/${id}`, { method: "PATCH", json: toPatch(form) });
      setBook(updated); setForm(toForm(updated));
      toast("Changes saved");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not save");
    } finally { setSaving(false); }
  }

  async function remove() {
    try {
      await api(`/api/books/${id}`, { method: "DELETE" });
      if (book!.pdf) await removeDeviceFile(book!.pdf.sha256);   // this device's copy goes too
      toast(`Deleted “${book!.title}”`);
      navigate("/library", { replace: true });
    } catch (err) {
      setConfirmDelete(false);
      toast(err instanceof Error ? err.message : "Could not delete", "error");
    }
  }

  return (
    <>
      <PageHeader
        title={book.title}
        subtitle={book.authors.join(", ") || "Author not set"}
        crumbs={[{ label: "Atlas", to: "/" }, { label: "My Library", to: "/library" }, { label: book.title }]}
      />
      <div className="grid gap-8 md:grid-cols-[14rem_1fr]">
        <aside className="glass h-fit max-w-60 p-4">
          <BookCover book={book} className="aspect-[3/4] w-full rounded-panel border border-line" />
          <div className="mt-3"><StatusBadge status={book.reading_status} /></div>
          {book.pdf && progress && (
            <div className="mt-3">
              <div role="progressbar" aria-label="Reading progress" aria-valuemin={0} aria-valuemax={100}
                aria-valuenow={Math.min(100, Math.round((progress.page / book.pdf.page_count) * 100))}
                className="h-2 overflow-hidden rounded-full bg-surface-2">
                <div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, (progress.page / book.pdf.page_count) * 100)}%` }} />
              </div>
              <div className="mt-1 text-xs text-muted">Page {progress.page} of {book.pdf.page_count}</div>
            </div>
          )}
          {book.pdf ? (
            <dl className="mt-4 space-y-1 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-muted">Pages</dt><dd>{book.pdf.page_count}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted">File size</dt><dd>{formatBytes(book.pdf.size_bytes)}</dd></div>
              {readTime && (
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Time read</dt>
                  <dd>{readTime.sessions ? formatDuration(readTime.total_seconds) : "Not yet"}</dd>
                </div>
              )}
              <div className="break-all text-muted">{book.pdf.original_filename}</div>
            </dl>
          ) : <p className="mt-4 text-sm text-muted">No PDF stored.</p>}
          {book.pdf && (
            <Link to={`/read/${book.id}`}
              className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-control bg-brand px-3.5 text-sm font-medium text-on-accent hover:brightness-110">
              <BookOpen aria-hidden size={16} />
              {progress ? `Continue reading (page ${progress.page} of ${book.pdf.page_count})` : "Start reading"}
            </Link>
          )}
          {book.pdf && (
            <a href={`/api/books/${book.id}/file`} target="_blank" rel="noreferrer"
              className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-control glass-flat px-3.5 text-sm font-medium hover:bg-surface-2">
              <ExternalLink aria-hidden size={16} />Open PDF
            </a>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <Link to={`/notes?book=${book.id}`} className="inline-flex min-h-10 items-center gap-2 rounded-control glass-flat px-3.5 text-sm font-medium hover:bg-surface-2">
              <NotebookPen aria-hidden size={16} />Notes
            </Link>
            <Link to={`/notes/new?book=${book.id}`} className="inline-flex min-h-10 items-center gap-2 rounded-control glass-flat px-3.5 text-sm font-medium hover:bg-surface-2">New note</Link>
          </div>
        </aside>

        <form onSubmit={save} aria-label="Book details" className="glass p-5">
          <Section title="Details">
            <div className="grid gap-4 sm:grid-cols-2">
              <Input className="sm:col-span-2" label="Title" value={form.title} onChange={(e) => set("title", e.target.value)} required />
              <Input className="sm:col-span-2" label="Authors" hint="Separate several authors with a semicolon." value={form.authors} onChange={(e) => set("authors", e.target.value)} />
              <Input label="Publisher" value={form.publisher} onChange={(e) => set("publisher", e.target.value)} />
              <Input label="Edition" value={form.edition} onChange={(e) => set("edition", e.target.value)} />
              <Input label="Publication year" inputMode="numeric" value={form.year} onChange={(e) => set("year", e.target.value)} />
              <Input label="ISBN" value={form.isbn} onChange={(e) => set("isbn", e.target.value)} />
              <div>
                <Input label="Category" list="category-options" value={form.category} onChange={(e) => set("category", e.target.value)} />
                <datalist id="category-options">{categories.map((c) => <option key={c.name} value={c.name} />)}</datalist>
              </div>
              <Select label="Difficulty" value={form.difficulty} onChange={(e) => set("difficulty", e.target.value)}>
                <option value="">Not set</option>
                {DIFFICULTIES.map((d) => <option key={d} value={d}>{d[0].toUpperCase() + d.slice(1)}</option>)}
              </Select>
              <label className="flex min-h-10 items-center gap-2.5 text-sm sm:col-span-2">
                <input type="checkbox" checked={form.physical} onChange={(e) => set("physical", e.target.checked)} className="size-4 accent-[var(--accent)]" />
                I own a physical copy
              </label>
            </div>
          </Section>

          <Section title="Your reading">
            <div className="grid gap-4 sm:grid-cols-2">
              <Select label="Reading status" value={form.status} onChange={(e) => set("status", e.target.value)}>
                {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </Select>
              <Select label="Your rating" value={form.rating} onChange={(e) => set("rating", e.target.value)}>
                <option value="">Not rated</option>
                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} of 5</option>)}
              </Select>
              <Textarea className="sm:col-span-2" label="Description" value={form.description} onChange={(e) => set("description", e.target.value)} />
              <Textarea className="sm:col-span-2" label="Your review" value={form.review} onChange={(e) => set("review", e.target.value)} />
            </div>
            <p className="mt-3 text-sm text-muted">A book is only marked Completed when you choose it here. Opening the last page never does.</p>
          </Section>

          {formError && <p role="alert" className="mb-4 text-sm text-danger">{formError}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" variant="primary" disabled={!dirty || saving}>{saving ? "Saving…" : "Save changes"}</Button>
            <span aria-live="polite" className="text-sm text-muted">{dirty ? "Unsaved changes" : "All changes saved"}</span>
            <Button variant="danger" className="ml-auto" onClick={() => setConfirmDelete(true)}><Trash2 aria-hidden size={16} />Delete book</Button>
          </div>
        </form>
      </div>

      <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Delete book">
        <div className="p-5">
          <h2 className="font-display text-2xl text-heading">Delete this book?</h2>
          <p className="mt-2 text-sm">
            “{book.title}” will be removed from Atlas, together with its stored PDF copy, cover and bookmarks. Your notes about it are kept. Your original file elsewhere is not affected. This cannot be undone.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <Button onClick={() => setConfirmDelete(false)}>Cancel</Button>
            <Button variant="danger" onClick={remove}>Delete permanently</Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
