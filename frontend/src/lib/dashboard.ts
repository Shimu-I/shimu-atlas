import { api } from "./api";
import type { Book } from "./books";

export interface DashboardData {
  continue_reading: { book: Book; page: number; page_count: number } | null;
  today_seconds: number;
  streak_days: number;
  in_progress: number;
  total_books: number;
  tracking: boolean;
  recent: Book[];
}

export const dashboardKey = () =>
  `/api/dashboard?tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC")}`;

export const loadDashboard = () => api<DashboardData>(dashboardKey());

/** Compact duration for stat tiles: "0 min", "<1 min", "45 min", "2 h 15 min". */
export function statDuration(totalSeconds: number): string {
  if (totalSeconds > 0 && totalSeconds < 60) return "<1 min";
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}
