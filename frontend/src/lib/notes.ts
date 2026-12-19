import { api, ApiError } from "./api";

export interface Note {
  id: number; title: string | null; body: string; origin: string;
  book_id: number | null; book_title: string | null; book_removed: boolean; page: number | null;
  tags: string[]; revision: number; created_at: string; updated_at: string; deleted_at: string | null;
}
export interface NotePage { items: Note[]; total: number; page: number; page_size: number }
export interface TagCount { name: string; count: number }

export interface NoteFilters { q: string; tag: string; bookId: number | null; trash: boolean }

export const notesKey = (f: NoteFilters) => {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  if (f.tag) p.set("tag", f.tag);
  if (f.bookId !== null) p.set("book_id", String(f.bookId));
  if (f.trash) p.set("trash", "true");
  return `/api/notes?${p}`;
};

export interface NoteFields { title: string | null; body: string; tags: string[]; book_id?: number | null; page?: number | null }

export const createNote = (f: NoteFields, keepalive = false) => api<Note>("/api/notes", { method: "POST", json: f, keepalive });

export type SaveResult = { ok: true; note: Note } | { ok: false; conflict: Note };

/** A 409 means the note was saved elsewhere meanwhile; it is returned, not thrown. */
export async function saveNote(id: number, revision: number, f: NoteFields, keepalive = false): Promise<SaveResult> {
  try {
    return { ok: true, note: await api<Note>(`/api/notes/${id}`, { method: "PATCH", json: { revision, ...f }, keepalive }) };
  } catch (e) {
    if (e instanceof ApiError && e.status === 409 && e.data.current) return { ok: false, conflict: e.data.current as Note };
    throw e;
  }
}

export const trashNote = (id: number) => api<void>(`/api/notes/${id}`, { method: "DELETE" });
export const restoreNote = (id: number) => api<Note>(`/api/notes/${id}/restore`, { method: "POST" });
export const eraseNote = (id: number) => api<void>(`/api/notes/${id}?permanent=true`, { method: "DELETE" });

/** First non-empty line, for lists. */
export const noteHeading = (n: Pick<Note, "title" | "body">) =>
  n.title || n.body.split("\n").map((l) => l.replace(/^#+\s*/, "").trim()).find(Boolean) || "Untitled note";
