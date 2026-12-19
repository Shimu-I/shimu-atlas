import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { BookOpen, RotateCcw, Trash2, X } from "lucide-react";
import { api } from "../../lib/api";
import { useCached } from "../../lib/cache";
import type { BookPage } from "../../lib/books";
import { createNote, eraseNote, restoreNote, saveNote, trashNote, type Note } from "../../lib/notes";
import { Button } from "../../components/ui/Button";
import { Dialog } from "../../components/ui/Dialog";
import { Skeleton } from "../../components/ui/Skeleton";
import { Markdown } from "./Markdown";

interface Form { title: string; body: string; tags: string[]; bookId: number | null; page: string }
type Status = "idle" | "saving" | "saved" | "error" | "conflict";

const toForm = (n: Note): Form => ({ title: n.title ?? "", body: n.body, tags: n.tags, bookId: n.book_id, page: n.page ? String(n.page) : "" });
const field = "w-full rounded-control border border-line-strong bg-surface px-3 text-sm text-fg placeholder:text-muted";

export interface EditorProps {
  id: number | null;                       // null = a new note, created on the first real edit
  preset?: { bookId: number | null; page: number | null };
  onCreated: (id: number) => void;
  onChanged: () => void;                   // refresh the list
  onClosed: () => void;                    // note was trashed / erased
  note?: Note;
}

export function NoteEditor({ id, preset, onCreated, onChanged, onClosed, note }: EditorProps) {
  const [form, setForm] = useState<Form>(() => note ? toForm(note) : { title: "", body: "", tags: [], bookId: preset?.bookId ?? null, page: preset?.page ? String(preset.page) : "" });
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");
  const [theirs, setTheirs] = useState<Note | null>(null);
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [tagText, setTagText] = useState("");
  const [confirmErase, setConfirmErase] = useState(false);
  const [trashed, setTrashed] = useState(Boolean(note?.deleted_at));

  const idRef = useRef(id);
  const rev = useRef(note?.revision ?? 0);
  const removedPlace = useRef(Boolean(note?.book_removed));
  const placeEdited = useRef(!note);          // only send book/page when the user changed them (or on create)
  const dirty = useRef(false);
  const latest = useRef(form);
  latest.current = form;
  const timer = useRef<number | undefined>(undefined);
  const saving = useRef<Promise<void> | null>(null);
  const cb = useRef({ onCreated, onChanged });   // keeps doSave stable however the parent re-renders
  cb.current = { onCreated, onChanged };

  const books = useCached<BookPage>("/api/books?page_size=100&sort=title&order=asc", () => api<BookPage>("/api/books?page_size=100&sort=title&order=asc"));

  const doSave = useCallback(async (keepalive = false) => {
    if (saving.current) { await saving.current; }
    if (!dirty.current) return;
    dirty.current = false;
    const f = latest.current;
    const empty = !f.title.trim() && !f.body.trim() && f.tags.length === 0;
    if (idRef.current === null && empty) return;
    setStatus("saving"); setError("");
    const run = (async () => {
      try {
        const place = placeEdited.current ? { book_id: f.bookId, page: f.bookId && f.page ? Number(f.page) : null } : {};
        const fields = { title: f.title.trim() || null, body: f.body, tags: f.tags, ...place };
        if (idRef.current === null) {
          const n = await createNote(fields, keepalive);
          idRef.current = n.id; rev.current = n.revision; cb.current.onCreated(n.id);
        } else {
          const r = await saveNote(idRef.current, rev.current, fields, keepalive);
          if (r.ok) rev.current = r.note.revision;
          else { setTheirs(r.conflict); setStatus("conflict"); return; }
        }
        setStatus("saved"); cb.current.onChanged();
      } catch (e) {
        dirty.current = true;
        setStatus("error"); setError(e instanceof Error ? e.message : "Could not save");
      }
    })();
    saving.current = run;
    await run;
    saving.current = null;
  }, []);

  const touch = (next: Partial<Form>, place = false) => {
    if (trashed) return;
    setForm((f) => ({ ...f, ...next }));
    if (place) placeEdited.current = true;
    dirty.current = true;
    if (status === "saved" || status === "idle") setStatus("idle");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void doSave(), 800);
  };

  // Save pending text when leaving the note or closing the tab.
  useEffect(() => {
    const flush = (keepalive = false) => { window.clearTimeout(timer.current); void doSave(keepalive); };
    const onHide = () => flush(true);   // keepalive lets the request finish even as the page closes
    window.addEventListener("pagehide", onHide);
    return () => { window.removeEventListener("pagehide", onHide); flush(); };
  }, [doSave]);

  const addTag = (raw: string) => {
    const t = raw.trim().toLowerCase().replace(/,/g, "");
    setTagText("");
    if (t && !form.tags.includes(t)) touch({ tags: [...form.tags, t] });
  };

  const keepMine = () => { if (theirs) { rev.current = theirs.revision; dirty.current = true; setTheirs(null); void doSave(); } };
  const useTheirs = () => { if (theirs) { rev.current = theirs.revision; setForm(toForm(theirs)); placeEdited.current = false; removedPlace.current = theirs.book_removed; dirty.current = false; setTheirs(null); setStatus("saved"); onChanged(); } };

  const moveToTrash = async () => {
    window.clearTimeout(timer.current);
    await doSave();
    if (idRef.current !== null) await trashNote(idRef.current);
    onChanged(); onClosed();
  };
  const restore = async () => { if (idRef.current === null) return; const n = await restoreNote(idRef.current); rev.current = n.revision; setTrashed(false); setStatus("idle"); onChanged(); };
  const erase = async () => { if (idRef.current === null) return; await eraseNote(idRef.current); setConfirmErase(false); onChanged(); onClosed(); };

  const bookTitle = form.bookId !== null ? books.data?.items.find((b) => b.id === form.bookId)?.title : undefined;
  const statusText = { idle: "", saving: "Saving…", saved: "Saved", error: error || "Could not save", conflict: "Changed on another device" }[status];

  return (
    <section aria-label="Note editor" className="glass flex min-h-[60vh] flex-col gap-4 p-4 md:p-5">
      {trashed && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-control bg-surface-2 p-3 text-sm">
          <span className="flex-1">This note is in the trash. It is erased for good after 30 days.</span>
          <Button onClick={() => void restore()}><RotateCcw size={16} />Restore</Button>
          <Button variant="danger" onClick={() => setConfirmErase(true)}>Delete forever</Button>
        </div>
      )}

      <div className="flex items-center gap-2">
        <input aria-label="Title" placeholder="Title (optional)" value={form.title} disabled={trashed} maxLength={200}
          onChange={(e) => touch({ title: e.target.value })}
          className="min-h-11 min-w-0 flex-1 bg-transparent font-display text-xl font-semibold text-heading placeholder:text-muted focus:outline-none" />
        <span role="status" aria-live="polite" className={`shrink-0 text-sm ${status === "error" || status === "conflict" ? "text-danger" : "text-muted"}`}>{statusText}</span>
        {!trashed && idRef.current !== null && <Button variant="ghost" className="min-h-11 min-w-11 shrink-0" aria-label="Move note to trash" onClick={() => void moveToTrash()}><Trash2 size={16} /></Button>}
      </div>

      {removedPlace.current && !placeEdited.current && note?.book_title ? (
        <p className="text-sm text-muted"><BookOpen aria-hidden size={14} className="mr-1 inline" />From “{note.book_title}”, which is no longer in your library{note.page ? `, page ${note.page}` : ""}.</p>
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-0 flex-1 text-sm">
            <span className="mb-1 block font-medium">Book</span>
            <select aria-label="Book" disabled={trashed} value={form.bookId ?? ""} className={`${field} min-h-11`}
              onChange={(e) => touch({ bookId: e.target.value ? Number(e.target.value) : null, page: "" }, true)}>
              <option value="">No book</option>
              {books.data?.items.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
              {form.bookId !== null && !books.data?.items.some((b) => b.id === form.bookId) && <option value={form.bookId}>Book #{form.bookId}</option>}
            </select>
          </label>
          {form.bookId !== null && (
            <label className="w-24 text-sm">
              <span className="mb-1 block font-medium">Page</span>
              <input aria-label="Page" inputMode="numeric" disabled={trashed} value={form.page} className={`${field} min-h-11`}
                onChange={(e) => touch({ page: e.target.value.replace(/\D/g, "").slice(0, 5) }, true)} />
            </label>
          )}
          {form.bookId !== null && (
            <Link to={`/read/${form.bookId}${form.page ? `?page=${form.page}` : ""}`} className="inline-flex min-h-11 items-center gap-2 rounded-control border border-line-strong px-3 text-sm hover:bg-surface-2">
              <BookOpen aria-hidden size={16} />Open {form.page ? `page ${form.page}` : "book"}{bookTitle ? "" : ""}
            </Link>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {form.tags.map((t) => (
          <span key={t} className="inline-flex min-h-11 items-center gap-0.5 rounded-full border border-line bg-surface-2 pl-3 text-sm">
            {t}
            {!trashed && <button aria-label={`Remove tag ${t}`} className="flex size-11 items-center justify-center rounded-full hover:bg-surface" onClick={() => touch({ tags: form.tags.filter((x) => x !== t) })}><X size={14} /></button>}
          </span>
        ))}
        {!trashed && form.tags.length < 20 && (
          <input aria-label="Add tag" placeholder="Add tag, press Enter" value={tagText} maxLength={40}
            onChange={(e) => (e.target.value.endsWith(",") ? addTag(e.target.value) : setTagText(e.target.value))}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTag(tagText); } }}
            onBlur={() => tagText && addTag(tagText)}
            className="min-h-11 w-44 rounded-control bg-transparent px-2 text-sm placeholder:text-muted focus:outline-none" />
        )}
      </div>

      <div role="tablist" aria-label="Editor view" className="flex gap-1 md:hidden">
        {(["write", "preview"] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className={`min-h-11 flex-1 rounded-control text-sm font-medium ${tab === t ? "bg-brand text-on-accent" : "bg-surface-2"}`}>{t === "write" ? "Write" : "Preview"}</button>
        ))}
      </div>

      <div className="grid flex-1 gap-4 md:grid-cols-2">
        <textarea aria-label="Note text (Markdown)" placeholder={"Write in Markdown.\n\n# Heading\n- a list\n**bold**, `code`"} value={form.body} disabled={trashed}
          onChange={(e) => touch({ body: e.target.value })}
          className={`${field} min-h-[40vh] resize-y p-3 font-mono leading-relaxed ${tab === "preview" ? "hidden md:block" : ""}`} />
        <div aria-label="Preview" className={`min-h-[40vh] rounded-control border border-line bg-surface/60 p-3 ${tab === "write" ? "hidden md:block" : ""}`}>
          {form.body.trim() ? <Markdown>{form.body}</Markdown> : <p className="text-sm text-muted">The preview appears here.</p>}
        </div>
      </div>

      <Dialog open={theirs !== null} onClose={() => setTheirs(null)} title="Note changed on another device">
        <div className="p-5">
          <h2 className="font-display text-lg font-semibold">This note changed on another device</h2>
          <p className="mt-2 text-sm text-muted">You and another device both edited this note. Nothing was overwritten. Which version do you want to keep?</p>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button onClick={useTheirs}>Use the other version</Button>
            <Button variant="primary" onClick={keepMine}>Keep my version</Button>
          </div>
        </div>
      </Dialog>
      <Dialog open={confirmErase} onClose={() => setConfirmErase(false)} title="Delete note forever">
        <div className="p-5">
          <h2 className="font-display text-lg font-semibold">Delete this note forever?</h2>
          <p className="mt-2 text-sm text-muted">This cannot be undone.</p>
          <div className="mt-5 flex justify-end gap-2">
            <Button onClick={() => setConfirmErase(false)}>Cancel</Button>
            <Button variant="danger" onClick={() => void erase()}>Delete forever</Button>
          </div>
        </div>
      </Dialog>
    </section>
  );
}

export function EditorSkeleton() {
  return <div role="status" aria-label="Loading" className="glass p-5"><Skeleton className="mb-4 h-8 w-1/2" /><Skeleton className="h-64 w-full" /></div>;
}
