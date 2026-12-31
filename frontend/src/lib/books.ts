export const STATUSES = [
  { value: "not_started", label: "Not started" },
  { value: "reading", label: "Currently reading" },
  { value: "paused", label: "Paused" },
  { value: "completed", label: "Completed" },
  { value: "revisit", label: "Want to revisit" },
] as const;
export type Status = (typeof STATUSES)[number]["value"];
export const statusLabel = (s: string) => STATUSES.find((x) => x.value === s)?.label ?? s;

export const DIFFICULTIES = ["beginner", "intermediate", "advanced"] as const;

export interface Book {
  id: number;
  title: string;
  authors: string[];
  publisher: string | null;
  edition: string | null;
  publication_year: number | null;
  isbn: string | null;
  description: string | null;
  category: string | null;
  difficulty: string | null;
  physical_copy: boolean;
  rating: number | null;
  review: string | null;
  reading_status: Status;
  pdf: { page_count: number; size_bytes: number; original_filename: string; sha256: string; on_server: boolean } | null;
  has_cover: boolean;
  created_at: string;
  updated_at: string;
}

export interface BookPage { items: Book[]; total: number; page: number; page_size: number }
export interface CategoryCount { name: string; count: number }

export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

/** One click opens the book to read when it has a PDF; a paper-only book opens its details. */
export const openHref = (b: Pick<Book, "id" | "pdf">) => (b.pdf ? `/read/${b.id}` : `/library/${b.id}`);
