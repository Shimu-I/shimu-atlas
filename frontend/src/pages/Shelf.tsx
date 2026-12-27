import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ImagePlus, LibraryBig, Plus, Search } from "lucide-react";
import { api } from "../lib/api";
import { useCached } from "../lib/cache";
import type { Book, BookPage } from "../lib/books";
import { authorLine, groupShelves } from "../lib/shelf";
import { PageHeader } from "../components/ui/PageHeader";
import { EmptyState } from "../components/ui/EmptyState";
import { Button } from "../components/ui/Button";
import { PageSkeleton } from "../components/ui/Skeleton";
import { BookCover } from "../features/library/BookCover";
import { AddPhysicalDialog } from "../features/shelf/AddPhysicalDialog";
import { CoversFromPdfDialog } from "../features/shelf/CoversFromPdfDialog";

const KEY = "/api/books?physical=true&sort=added&order=asc&page_size=100";

export function ShelfPage() {
  const [reload, setReload] = useState(0);
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [covers, setCovers] = useState(false);
  const { data, loading, error } = useCached<BookPage>(KEY, () => api<BookPage>(KEY), reload);
  const books = data?.items ?? [];
  const shelves = useMemo(() => groupShelves(books, q), [books, q]);
  const missing = useMemo(() => books.filter((b) => !b.has_cover), [books]);
  const refresh = () => setReload((n) => n + 1);

  return (
    <>
      <PageHeader
        title="My Shelf"
        subtitle="The books you own on paper, sorted the way you read them."
        crumbs={[{ label: "Atlas", to: "/" }, { label: "My Shelf" }]}
        actions={
          <div className="flex flex-wrap gap-2">
            {missing.length > 0 && <Button onClick={() => setCovers(true)}><ImagePlus aria-hidden size={16} />Add covers from a PDF</Button>}
            <Button variant="primary" onClick={() => setAdding(true)}><Plus aria-hidden size={16} />Add a book</Button>
          </div>
        }
      />

      {loading && !data && <PageSkeleton />}
      {error && !data && <p role="alert" className="text-danger">{error}</p>}

      {data && books.length === 0 && (
        <EmptyState icon={LibraryBig} title="Your shelf is empty" action={<Button variant="primary" onClick={() => setAdding(true)}>Add your first book</Button>}>
          Add the books you own on paper. Nothing is made up: only what you add appears here.
        </EmptyState>
      )}

      {books.length > 0 && (
        <>
          <div className="mb-6 flex flex-wrap items-center gap-3">
            <label className="relative block w-full max-w-sm">
              <span className="sr-only">Search your shelf</span>
              <Search aria-hidden size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, author or category"
                className="min-h-10 w-full rounded-control border border-line-strong bg-surface pl-9 pr-3 text-sm placeholder:text-muted" />
            </label>
            <p className="text-sm text-muted">{books.length} book{books.length === 1 ? "" : "s"} · {groupShelves(books).length} shelves</p>
          </div>

          {shelves.length === 0 && <p className="text-muted">Nothing on your shelf matches “{q}”.</p>}

          <div className="space-y-10">
            {shelves.map((s) => (
              <section key={s.name} aria-labelledby={`shelf-${s.name}`}>
                <h2 id={`shelf-${s.name}`} className="mb-3 flex items-baseline gap-2 font-display text-lg font-semibold">
                  {s.name}<span className="text-sm font-normal text-muted">{s.books.length}</span>
                </h2>
                <ul className="grid grid-cols-3 gap-x-4 gap-y-8 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-7">
                  {s.books.map((b) => <ShelfBook key={b.id} book={b} />)}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}

      <AddPhysicalDialog open={adding} onClose={() => setAdding(false)} onAdded={refresh} categories={[...new Set(books.map((b) => b.category).filter((c): c is string => !!c))]} />
      <CoversFromPdfDialog open={covers} onClose={() => setCovers(false)} onDone={refresh} missing={missing} />
    </>
  );
}

function ShelfBook({ book }: { book: Book }) {
  return (
    <li className="group relative pb-3 after:absolute after:-inset-x-2 after:bottom-0 after:h-2.5 after:rounded-sm after:bg-gradient-to-b after:from-[#8a5a35] after:to-[#4a2c17] after:shadow-md after:content-['']">
      <Link to={`/library/${book.id}`} className="block rounded-sm outline-offset-4" title={book.title}>
        <BookCover book={book} className="aspect-[3/4] w-full rounded-[3px] shadow-[0_8px_16px_-6px_rgb(0_0_0/0.55),inset_3px_0_4px_-2px_rgb(255_255_255/0.35)] transition-transform duration-200 group-hover:-translate-y-1.5 group-focus-within:-translate-y-1.5" />
        <span className="mt-2 line-clamp-2 block text-xs font-medium leading-snug">{book.title}</span>
        <span className="line-clamp-1 block text-[11px] text-muted">{authorLine(book.authors)}</span>
      </Link>
    </li>
  );
}
