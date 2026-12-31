import { useEffect, useState } from "react";
import { ArrowRight, BookOpen, Flame, Library, Plus, Sparkles, Timer } from "lucide-react";
import { Link } from "react-router-dom";
import { dashboardKey, loadDashboard, statDuration, type DashboardData } from "../lib/dashboard";
import { useCached } from "../lib/cache";
import { prefetch, prefetchProps } from "../lib/prefetch";
import { Skeleton } from "../components/ui/Skeleton";
import { BookCover } from "../features/library/BookCover";
import { DetailsLink } from "../features/library/BookCard";
import { openHref } from "../lib/books";
import { AddBookDialog } from "../features/library/AddBookDialog";

const tile = "glass flex items-center gap-4 p-4";

function Stat({ icon: Icon, value, label }: { icon: typeof Timer; value: string; label: string }) {
  return (
    <div className="flex flex-1 items-center gap-3 px-4 py-3">
      <Icon aria-hidden size={26} className="shrink-0 text-accent-text" />
      <div>
        <div className="font-display text-lg font-semibold leading-tight text-heading">{value}</div>
        <div className="text-sm text-muted">{label}</div>
      </div>
    </div>
  );
}

export function Dashboard() {
  const [adding, setAdding] = useState(false);
  const [reload, setReload] = useState(0);
  const { data, error: failed } = useCached<DashboardData>(dashboardKey(), loadDashboard, reload);
  const error = Boolean(failed);

  // While the Home page is open, quietly fetch the reader code so "Continue reading" opens instantly.
  const contId = data?.continue_reading?.book.id;
  useEffect(() => {
    if (contId === undefined) return;
    const run = () => prefetch(`/read/${contId}`);
    if ("requestIdleCallback" in window) { const h = window.requestIdleCallback(run); return () => window.cancelIdleCallback(h); }
    const t = setTimeout(run, 1500);
    return () => clearTimeout(t);
  }, [contId]);

  const cont = data?.continue_reading;
  const pct = cont ? Math.min(100, Math.round((cont.page / Math.max(1, cont.page_count)) * 100)) : 0;

  return (
    <>
      <section className="pb-8 pt-6 md:pb-10 md:pt-10">
        <p className="text-lg text-muted">Welcome back,</p>
        <h1 className="font-display text-4xl font-bold leading-tight text-gradient md:text-6xl">
          Keep exploring knowledge <Sparkles aria-hidden className="inline size-7 align-middle text-accent-text md:size-10" />
        </h1>
        <p className="mt-3 max-w-xl text-base text-muted md:text-lg">
          Your books, your pages, your reading time. All stored on your own computer.
        </p>
      </section>

      {error && <p role="alert" className="glass mb-6 p-4 text-danger">Could not load your numbers. Is the server running?</p>}

      <div className="grid gap-6 lg:grid-cols-5">
        <section aria-labelledby="cont-h" className="glass min-w-0 p-5 lg:col-span-3">
          <h2 id="cont-h" className="mb-4 font-display text-lg font-semibold text-heading">Continue reading</h2>
          {!data ? <div role="status" aria-label="Loading" className="flex items-center gap-4"><Skeleton className="h-28 w-20" /><div className="flex-1"><Skeleton className="mb-2 h-5 w-3/4" /><Skeleton className="mb-3 h-4 w-1/3" /><Skeleton className="h-2 w-full" /></div></div> : cont ? (
            <Link to={`/read/${cont.book.id}`} {...prefetchProps(`/read/${cont.book.id}`)} className="group flex items-center gap-4">
              <BookCover book={cont.book} className="h-28 w-20 shrink-0 rounded-control shadow-md" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-lg font-semibold">{cont.book.title}</div>
                <div className="truncate text-sm text-muted">{cont.book.authors.join(", ") || "Unknown author"}</div>
                <div className="mt-3 flex items-center gap-3">
                  <div role="progressbar" aria-label="Reading progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}
                    className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
                    <div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
                  </div>
                  <span className="text-sm tabular-nums text-muted">{pct}%</span>
                </div>
                <div className="mt-1 text-sm text-muted">Page {cont.page} of {cont.page_count}</div>
              </div>
              <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand text-on-accent group-hover:brightness-110"><ArrowRight size={18} /></span>
            </Link>
          ) : (
            <div className="flex flex-col items-start gap-3">
              <p className="text-muted">{data.total_books ? "Open a book and your place is remembered here." : "Your library is empty. Add your first PDF to begin."}</p>
              {data.total_books
                ? <Link to="/library" className="inline-flex min-h-11 items-center gap-2 rounded-control bg-brand px-4 text-sm font-medium text-on-accent">Open My Library</Link>
                : <button onClick={() => setAdding(true)} className="inline-flex min-h-11 items-center gap-2 rounded-control bg-brand px-4 text-sm font-medium text-on-accent"><Plus size={16} />Add book</button>}
            </div>
          )}
        </section>

        <section aria-label="Quick actions" className="grid min-w-0 gap-3 lg:col-span-2">
          <button onClick={() => setAdding(true)} className={`${tile} text-left hover:bg-surface-2`}>
            <Plus aria-hidden className="text-accent-text" /><span className="font-medium">Add Book</span>
          </button>
          <Link to="/library" {...prefetchProps("/library")} className={`${tile} hover:bg-surface-2`}>
            <Library aria-hidden className="text-accent-text" /><span className="font-medium">Open Library</span>
          </Link>
          <div aria-disabled="true" className={`${tile} opacity-60`}>
            <Sparkles aria-hidden className="text-accent-text" /><span className="font-medium">Ask AI</span>
            <span className="ml-auto rounded-full border border-current px-2 text-[10px] uppercase tracking-wide">Soon</span>
          </div>
        </section>
      </div>

      <section aria-label="Your numbers" className="glass mt-6 flex flex-col divide-y divide-line sm:flex-row sm:divide-x sm:divide-y-0">
        <Stat icon={Timer} value={data ? statDuration(data.today_seconds) : "–"} label="Read today" />
        <Stat icon={Flame} value={data ? `${data.streak_days} ${data.streak_days === 1 ? "day" : "days"}` : "–"} label="Streak" />
        <Stat icon={BookOpen} value={data ? String(data.in_progress) : "–"} label={data?.in_progress === 1 ? "Book in progress" : "Books in progress"} />
      </section>

      <section aria-labelledby="recent-h" className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="recent-h" className="font-display text-xl font-semibold text-heading">Recently added</h2>
          <Link to="/library" className="inline-flex min-h-11 items-center gap-1 text-sm text-accent-text hover:underline">View all <ArrowRight size={14} /></Link>
        </div>
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {data?.recent.slice(0, 4).map((b) => (
            <li key={b.id} className="relative">
              <Link to={openHref(b)} {...prefetchProps(openHref(b))} className="glass block overflow-hidden hover:brightness-110">
                <BookCover book={b} className="aspect-[3/4] w-full" />
                <div className="p-3">
                  <div className="truncate text-sm font-medium">{b.title}</div>
                  <div className="truncate text-xs text-muted">{b.authors.join(", ") || "Unknown author"}</div>
                </div>
              </Link>
              <DetailsLink book={b} className="absolute right-2 top-2" />
            </li>
          ))}
          <li>
            <button onClick={() => setAdding(true)}
              className="flex aspect-[3/4] w-full flex-col items-center justify-center gap-2 rounded-panel border-2 border-dashed border-line-strong text-muted hover:bg-surface-2 hover:text-fg">
              <Plus aria-hidden /><span className="text-sm font-medium">Add more</span>
            </button>
          </li>
        </ul>
      </section>

      <AddBookDialog open={adding} onClose={() => setAdding(false)} onAdded={() => setReload((n) => n + 1)} />
    </>
  );
}
