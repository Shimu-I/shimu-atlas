import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, NotebookPen, Plus, Search, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { useCached } from "../lib/cache";
import { notesKey, noteHeading, type Note, type NotePage, type TagCount } from "../lib/notes";
import { PageHeader } from "../components/ui/PageHeader";
import { EmptyState } from "../components/ui/EmptyState";
import { Skeleton } from "../components/ui/Skeleton";
import { EditorSkeleton, NoteEditor } from "../features/notes/NoteEditor";

const when = (iso: string) => new Date(iso + "Z").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

function OpenNote({ id, onCreated, onChanged, onClosed }: { id: number; onCreated: (id: number) => void; onChanged: () => void; onClosed: () => void }) {
  const key = `/api/notes/${id}`;
  const { data, error } = useCached<Note>(key, () => api<Note>(key));
  if (error) return <p role="alert" className="glass p-4 text-danger">{error}</p>;
  if (!data) return <EditorSkeleton />;
  // Remount per note so the editor's form always matches the note on screen.
  return <NoteEditor key={`${data.id}`} id={data.id} note={data} onCreated={onCreated} onChanged={onChanged} onClosed={onClosed} />;
}

export function NotesPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const tag = params.get("tag") ?? "";
  const trash = params.get("trash") === "1";
  const bookParam = params.get("book");
  const bookId = bookParam && /^\d+$/.test(bookParam) ? Number(bookParam) : null;
  const pageParam = params.get("page");
  const [search, setSearch] = useState(q);
  const [version, setVersion] = useState(0);
  const adopted = useRef<number | null>(null);   // a new note that just got its id keeps its editor (no remount)
  const [session, setSession] = useState(0);        // bumped by "New note" so it always starts blank

  useEffect(() => { setSearch(q); }, [q]);
  useEffect(() => {
    const t = setTimeout(() => {
      if (search === q) return;
      const next = new URLSearchParams(params);
      if (search) next.set("q", search); else next.delete("q");
      setParams(next, { replace: true });
    }, 250);
    return () => clearTimeout(t);
  }, [search, q, params, setParams]);

  const filters = { q, tag, bookId, trash };
  const listKey = notesKey(filters);
  const list = useCached<NotePage>(listKey, () => api<NotePage>(listKey), version);
  const tags = useCached<TagCount[]>("/api/tags", () => api<TagCount[]>("/api/tags"), version);

  const onChanged = useCallback(() => setVersion((v) => v + 1), []);
  const keep = params.toString() ? `?${params}` : "";
  const onCreated = useCallback((nid: number) => { adopted.current = nid; navigate(`/notes/${nid}${keep}`, { replace: true }); onChanged(); }, [navigate, keep, onChanged]);
  const onClosed = useCallback(() => navigate(`/notes${keep}`), [navigate, keep]);

  const setParam = (k: string, v: string) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n); };
  const isNew = id === "new";
  const noteId = id && !isNew && /^\d+$/.test(id) ? Number(id) : null;
  if (!isNew && adopted.current !== null && noteId !== adopted.current) adopted.current = null;
  const editing = isNew || noteId !== null;
  const items = list.data?.items ?? [];

  return (
    <>
      <PageHeader title="My Notes" subtitle="Your own writing, saved as you type." crumbs={[{ label: "Atlas", to: "/" }, { label: "My Notes" }]}
        actions={<Link to={`/notes/new${keep}`} onClick={() => { adopted.current = null; setSession((s) => s + 1); }} className="inline-flex min-h-11 items-center gap-2 rounded-control bg-brand px-4 text-sm font-medium text-on-accent shadow-sm hover:brightness-110"><Plus size={16} />New note</Link>} />

      <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
        <div className={`${editing ? "hidden lg:block" : ""} min-w-0`}>
          <div className="glass-flat mb-3 flex min-h-11 items-center gap-2 rounded-full px-4">
            <Search aria-hidden size={16} className="text-muted" />
            <input aria-label="Search notes" placeholder="Search notes…" value={search} onChange={(e) => setSearch(e.target.value)}
              className="min-h-11 flex-1 bg-transparent text-sm placeholder:text-muted focus:outline-none" />
          </div>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {(tags.data ?? []).map((t) => (
              <button key={t.name} aria-pressed={tag === t.name} onClick={() => setParam("tag", tag === t.name ? "" : t.name)}
                className={`min-h-9 rounded-full border px-3 text-sm ${tag === t.name ? "border-transparent bg-brand text-on-accent" : "border-line hover:bg-surface-2"}`}>
                {t.name} <span className="opacity-70">{t.count}</span>
              </button>
            ))}
            <button aria-pressed={trash} onClick={() => setParam("trash", trash ? "" : "1")}
              className={`ml-auto inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm ${trash ? "border-transparent bg-brand text-on-accent" : "border-line hover:bg-surface-2"}`}>
              <Trash2 aria-hidden size={14} />Trash
            </button>
          </div>
          {bookId !== null && <p className="mb-3 text-sm text-muted">Showing notes for one book. <button className="underline" onClick={() => setParam("book", "")}>Show all</button></p>}

          {list.loading ? (
            <div role="status" aria-label="Loading" className="grid gap-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 w-full !rounded-panel" />)}</div>
          ) : list.error ? (
            <p role="alert" className="glass p-4 text-danger">{list.error}</p>
          ) : items.length === 0 ? (
            <EmptyState icon={NotebookPen} title={trash ? "The trash is empty" : q || tag || bookId !== null ? "No notes match" : "No notes yet"}>
              {trash ? "Deleted notes wait here for 30 days." : q || tag || bookId !== null ? "Try a different word or clear the filters." : "Write your first note. It is saved automatically as you type."}
            </EmptyState>
          ) : (
            <ul className="grid gap-3" aria-label={trash ? "Trashed notes" : "Notes"}>
              {items.map((n) => (
                <li key={n.id}>
                  <Link to={`/notes/${n.id}${keep}`} aria-current={noteId === n.id ? "true" : undefined}
                    className={`glass block min-h-11 p-4 hover:brightness-110 ${noteId === n.id ? "!border-accent" : ""}`}>
                    <div className="truncate font-medium">{noteHeading(n)}</div>
                    <p className="mt-1 line-clamp-2 text-sm text-muted">{n.body.replace(/[#*`>_-]/g, "").trim() || "Empty note"}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                      {n.book_title && <span className="truncate">{n.book_title}{n.page ? ` · p. ${n.page}` : ""}{n.book_removed ? " (removed)" : ""}</span>}
                      <span>{when(n.updated_at)}</span>
                      {n.tags.map((t) => <span key={t} className="rounded-full bg-surface-2 px-2 py-0.5">{t}</span>)}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {list.data && list.data.total > items.length && <p className="mt-3 text-sm text-muted">Showing the newest {items.length} of {list.data.total}. Search to narrow it down.</p>}
        </div>

        <div className={`${editing ? "" : "hidden lg:block"} min-w-0`}>
          {editing && <Link to={`/notes${keep}`} className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm text-accent-text hover:underline lg:hidden"><ArrowLeft size={16} />All notes</Link>}
          {isNew ? (
            <NoteEditor key={`new-${session}`} id={null} preset={{ bookId, page: pageParam && /^\d+$/.test(pageParam) ? Number(pageParam) : null }}
              onCreated={onCreated} onChanged={onChanged} onClosed={onClosed} />
          ) : noteId !== null ? (
            adopted.current === noteId
              ? <NoteEditor key={`new-${session}`} id={null} onCreated={onCreated} onChanged={onChanged} onClosed={onClosed} />
              : <OpenNote key={noteId} id={noteId} onCreated={onCreated} onChanged={onChanged} onClosed={onClosed} />
          ) : (
            <div className="glass hidden min-h-[40vh] items-center justify-center p-8 text-center text-muted lg:flex">Pick a note on the left, or start a new one.</div>
          )}
        </div>
      </div>
    </>
  );
}
