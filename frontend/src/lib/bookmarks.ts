import { api } from "./api";

export interface Bookmark { id: number; page: number; label: string | null; created_at: string }

export const listBookmarks = (bookId: number) => api<Bookmark[]>(`/api/books/${bookId}/bookmarks`);
export const addBookmark = (bookId: number, page: number, label?: string) =>
  api<Bookmark>(`/api/books/${bookId}/bookmarks`, { method: "POST", json: { page, label: label || null } });
export const removeBookmark = (bookId: number, id: number) =>
  api<void>(`/api/books/${bookId}/bookmarks/${id}`, { method: "DELETE" });

export interface ReadingTime { total_seconds: number; sessions: number; last_read_at: string | null }
export const getReadingTime = (bookId: number) => api<ReadingTime>(`/api/books/${bookId}/reading-time`);

export const putSession = (bookId: number, id: string, activeSeconds: number, page: number, pagesVisited: number, keepalive = false) =>
  api<{ active_seconds: number; pages_visited: number }>(`/api/books/${bookId}/reading-sessions/${id}`, {
    method: "PUT", keepalive, json: { active_seconds: activeSeconds, page, pages_visited: pagesVisited },
  });

/** 0 -> "less than a minute", 3725 -> "1 h 2 min". */
export function formatDuration(totalSeconds: number): string {
  if (totalSeconds < 60) return "less than a minute";
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}
