import { useState } from "react";
import type { Book } from "../../lib/books";

/** Lazy-loaded cover; falls back to a plain initial tile when the PDF had no renderable first page. */
export function BookCover({ book, className = "" }: { book: Pick<Book, "id" | "title" | "has_cover">; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!book.has_cover || failed) {
    return (
      <div aria-hidden className={`flex items-center justify-center bg-surface-2 font-display text-3xl text-muted ${className}`}>
        {book.title.trim().charAt(0).toUpperCase() || "?"}
      </div>
    );
  }
  return (
    <img
      src={`/api/books/${book.id}/cover`}
      alt={`Cover of ${book.title}`}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={`bg-surface-2 object-cover ${className}`}
    />
  );
}
