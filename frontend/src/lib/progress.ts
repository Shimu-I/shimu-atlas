import { api, ApiError } from "./api";

export interface Progress { page: number; revision: number; page_count: number; updated_at: string }

export const getProgress = (bookId: number) => api<Progress | null>(`/api/books/${bookId}/progress`);

export type SaveResult = { ok: true; progress: Progress } | { ok: false; conflict: Progress };

/** Save the current page. A 409 means another device saved newer progress; it is not an error. */
export async function saveProgress(bookId: number, page: number, revision: number, keepalive = false): Promise<SaveResult> {
  try {
    const progress = await api<Progress>(`/api/books/${bookId}/progress`, { method: "PUT", json: { page, revision }, keepalive });
    return { ok: true, progress };
  } catch (e) {
    if (e instanceof ApiError && e.status === 409 && e.data.current) return { ok: false, conflict: e.data.current as Progress };
    throw e;
  }
}
