import { Link } from "react-router-dom";
import { Info } from "lucide-react";
import { openHref, type Book } from "../../lib/books";
import { StatusBadge } from "../../components/ui/Badge";
import { BookCover } from "./BookCover";
import { prefetchProps } from "../../lib/prefetch";

/** Small "details" button that sits beside a book, so the main click can open the reader. */
export function DetailsLink({ book, className = "" }: { book: Pick<Book, "id" | "title">; className?: string }) {
  return (
    <Link to={`/library/${book.id}`} {...prefetchProps(`/library/${book.id}`)} aria-label={`Details for ${book.title}`} title="Details"
      className={`flex size-9 items-center justify-center rounded-full border border-line bg-surface/90 text-muted shadow-sm backdrop-blur hover:text-fg ${className}`}>
      <Info aria-hidden size={16} />
    </Link>
  );
}

export function BookCard({ book }: { book: Book }) {
  const to = openHref(book);
  return (
    <li className="relative">
      <Link to={to} {...prefetchProps(to)} className="group glass block p-3 hover:border-line-strong">
        <BookCover book={book} className="mb-3 aspect-[3/4] w-full rounded-control border border-line" />
        <h3 className="line-clamp-2 text-sm font-semibold group-hover:underline">{book.title}</h3>
        <p className="mt-0.5 line-clamp-1 text-sm text-muted">{book.authors.join(", ") || "Author not set"}</p>
        <div className="mt-2"><StatusBadge status={book.reading_status} /></div>
      </Link>
      <DetailsLink book={book} className="absolute right-5 top-5" />
    </li>
  );
}

export function BookRow({ book }: { book: Book }) {
  const to = openHref(book);
  return (
    <li className="flex items-center gap-2">
      <Link to={to} {...prefetchProps(to)} className="flex min-w-0 flex-1 items-center gap-4 glass p-3 hover:border-line-strong">
        <BookCover book={book} className="h-20 w-14 shrink-0 rounded-control border border-line" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold">{book.title}</h3>
          <p className="truncate text-sm text-muted">{book.authors.join(", ") || "Author not set"}</p>
          <p className="mt-0.5 truncate text-xs text-muted">
            {[book.category, book.pdf ? `${book.pdf.page_count} pages` : null].filter(Boolean).join(" · ")}
          </p>
        </div>
        <StatusBadge status={book.reading_status} />
      </Link>
      <DetailsLink book={book} />
    </li>
  );
}
