import { getDeviceFile } from "../lib/deviceFiles";
import { AddPdfHere } from "../features/reader/AddPdfHere";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, BookOpen, Bookmark as BookmarkIcon, BookmarkCheck, ChevronLeft, ChevronRight, List, Maximize2, Moon, NotebookPen, ScrollText, Sun, Trash2, ZoomIn, ZoomOut } from "lucide-react";
import * as pdfjs from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { api, ApiError } from "../lib/api";
import type { Book } from "../lib/books";
import { getProgress, saveProgress, type Progress } from "../lib/progress";
import { ActiveTimer } from "../lib/activeTimer";
import { addBookmark, listBookmarks, putSession, removeBookmark, type Bookmark } from "../lib/bookmarks";
import { Button } from "../components/ui/Button";
import { Dialog } from "../components/ui/Dialog";
import { PdfCanvas } from "../features/reader/PdfCanvas";
import { BookSpread, type BookHandle } from "../features/reader/BookSpread";
import { chooseCols } from "../lib/spreads";

type View = "book" | "classic";
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode: fine */ } };

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

export function ReaderPage() {
  const { id } = useParams();
  const bookId = Number(id);
  const [search] = useSearchParams();
  const wantedPage = Number(search.get("page")) || 0;   // e.g. from a note: /read/3?page=42
  const [book, setBook] = useState<Book | null>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [missing, setMissing] = useState<Book | null>(null);   // the PDF is not on this device yet
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);            // multiplier on top of "fit width"
  const [natural, setNatural] = useState<number | null>(null);   // page-1 width at scale 1
  const [naturalH, setNaturalH] = useState<number | null>(null);  // page-1 height at scale 1
  const [boxWidth, setBoxWidth] = useState(0);
  const [boxHeight, setBoxHeight] = useState(0);
  const [view, setView] = useState<View>(() => (read("atlas.reader.view") === "classic" ? "classic" : "book"));
  const [night, setNight] = useState(() => read("atlas.reader.night") === "1");
  const bookRef = useRef<BookHandle>(null);
  const [conflict, setConflict] = useState<Progress | null>(null);
  const [ready, setReady] = useState(false);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [listOpen, setListOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const timerRef = useRef<ActiveTimer | null>(null);
  const pageRef = useRef(1);
  const boxRef = useRef<HTMLDivElement>(null);
  const revision = useRef(0);
  const pending = useRef<number | null>(null);
  const timer = useRef<number | undefined>(undefined);

  // Load book info, saved progress and the PDF.
  useEffect(() => {
    let dead = false;
    let task: ReturnType<typeof pdfjs.getDocument> | undefined;
    (async () => {
      try {
        const [b, prog, marks] = await Promise.all([
          api<Book>(`/api/books/${bookId}`), getProgress(bookId), listBookmarks(bookId).catch(() => [] as Bookmark[]),
        ]);
        if (dead) return;
        setBook(b);
        setBookmarks(marks);
        if (!b.pdf) { setError("This book has no PDF to read."); return; }
        if (prog) revision.current = prog.revision;
        if (wantedPage >= 1) setPage(Math.min(wantedPage, b.pdf.page_count));
        else if (prog) setPage(Math.min(prog.page, b.pdf.page_count));
        // Prefer the copy kept on this device; fall back to the server's copy for books added before.
        const local = await getDeviceFile(b.pdf.sha256);
        if (local) task = pdfjs.getDocument({ data: new Uint8Array(await local.arrayBuffer()) });
        else if (b.pdf.on_server) task = pdfjs.getDocument({ url: `/api/books/${bookId}/file`, withCredentials: true });
        else { setMissing(b); return; }
        const doc = await task.promise;
        if (dead) return;
        const first = await doc.getPage(1);
        const vp = first.getViewport({ scale: 1 });
        setNatural(vp.width);
        setNaturalH(vp.height);
        setPdf(doc);
        setReady(true);
      } catch (e) {
        if (dead) return;
        setError(e instanceof ApiError && e.status === 404 ? "That book was not found." : "This PDF could not be opened. Check that your Atlas server is running, then try again.");
      }
    })();
    return () => { dead = true; void task?.destroy(); };
  }, [bookId, reloadKey]);

  // Width of the reading area, for "fit to width".
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => { setBoxWidth(el.clientWidth); setBoxHeight(el.clientHeight); };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, [ready]);

  const flush = useCallback(async (keepalive = false) => {
    const target = pending.current;
    if (target === null) return;
    pending.current = null;
    try {
      const r = await saveProgress(bookId, target, revision.current, keepalive);
      if (r.ok) revision.current = r.progress.revision;
      else { revision.current = r.conflict.revision; setConflict(r.conflict); }
    } catch { pending.current = target; }   // network down: keep it and retry on the next change
  }, [bookId]);

  // Save the page shortly after it stops changing, and when the tab is hidden or closed.
  useEffect(() => {
    if (!ready) return;
    pending.current = page;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 800);
    return () => window.clearTimeout(timer.current);
  }, [page, ready, flush]);
  useEffect(() => {
    const onVisibility = () => { if (document.visibilityState === "hidden") void flush(true); };
    const onPageHide = () => void flush(true);   // pagehide fires while the page still reports "visible"
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => { document.removeEventListener("visibilitychange", onVisibility); window.removeEventListener("pagehide", onPageHide); void flush(true); };
  }, [flush]);

  // Active reading time: counts only while the tab is visible and something was done in the last minute.
  useEffect(() => { pageRef.current = page; }, [page]);
  useEffect(() => { if (ready) timerRef.current?.activity(page); }, [page, ready]);
  useEffect(() => {
    if (!ready) return;
    const timer = new ActiveTimer();
    timerRef.current = timer;
    timer.activity(pageRef.current);
    const send = async (s: { id: string; activeSeconds: number; pagesVisited: number }, keepalive = false) => {
      if (s.activeSeconds <= 0) return;
      try {
        const r = await putSession(bookId, s.id, s.activeSeconds, pageRef.current, s.pagesVisited, keepalive);
        if (s.id === timer.snapshot().id) timer.markReported(r.active_seconds);
      } catch { /* offline: the next report carries the time */ }
    };
    const flushNow = (keepalive = false) => { if (timer.hasUnreported()) void send(timer.snapshot(), keepalive); };
    const mark = () => timer.activity();
    const events = ["pointerdown", "pointermove", "keydown", "wheel", "scroll", "touchstart"] as const;
    events.forEach((e) => window.addEventListener(e, mark, { passive: true, capture: true }));
    document.addEventListener("selectionchange", mark);
    const second = window.setInterval(() => {
      const ended = timer.tick(document.visibilityState === "visible");
      if (ended) void send(ended);
    }, 1000);
    const report = window.setInterval(() => flushNow(), 15_000);
    const onVisibility = () => { if (document.visibilityState === "hidden") flushNow(true); };
    const onPageHide = () => flushNow(true);   // pagehide fires while the page still reports "visible"
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      events.forEach((e) => window.removeEventListener(e, mark, { capture: true }));
      document.removeEventListener("selectionchange", mark);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      window.clearInterval(second); window.clearInterval(report);
      flushNow(true);
    };
  }, [ready, bookId]);

  const markedHere = bookmarks.find((b) => b.page === page);
  const toggleBookmark = async () => {
    setNotice("");
    try {
      if (markedHere) {
        await removeBookmark(bookId, markedHere.id);
        setBookmarks((bs) => bs.filter((b) => b.id !== markedHere.id));
      } else {
        const b = await addBookmark(bookId, page);
        setBookmarks((bs) => [...bs.filter((x) => x.id !== b.id), b].sort((x, y) => x.page - y.page));
      }
    } catch { setNotice("Could not save the bookmark. Check that your Atlas server is running."); }
  };
  const deleteBookmark = async (b: Bookmark) => {
    try { await removeBookmark(bookId, b.id); setBookmarks((bs) => bs.filter((x) => x.id !== b.id)); }
    catch { setNotice("Could not remove the bookmark."); }
  };

  const total = book?.pdf?.page_count ?? 0;
  const go = useCallback((n: number) => setPage((p) => Math.min(Math.max(1, Math.round(n) || p), Math.max(total, 1))), [total]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA") return;
      const next = e.key === "ArrowRight" || e.key === "PageDown";
      const prev = e.key === "ArrowLeft" || e.key === "PageUp";
      if (!next && !prev) return;
      if (view === "book") bookRef.current?.turn(next ? 1 : -1);
      else go(page + (next ? 1 : -1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, page, view]);

  const step = (dir: 1 | -1) => { if (view === "book") bookRef.current?.turn(dir); else go(page + dir); };
  const chooseView = (v: View) => { setView(v); write("atlas.reader.view", v); };
  const toggleNight = () => setNight((n) => { write("atlas.reader.night", n ? "0" : "1"); return !n; });

  const cols = chooseCols(boxWidth, boxHeight);
  const layout = useMemo(() => {
    if (!natural || !naturalH || !boxWidth || !boxHeight) return null;
    const s = Math.min((boxWidth - 40) / (cols * natural), (boxHeight - 40) / naturalH, 4);
    if (!(s > 0)) return null;
    return { scale: s, pageW: Math.floor(natural * s), pageH: Math.floor(naturalH * s) };
  }, [natural, naturalH, boxWidth, boxHeight, cols]);

  const scale = useMemo(() => (natural && boxWidth ? ((boxWidth - 24) / natural) * zoom : 1), [natural, boxWidth, zoom]);
  const zoomBy = (dir: 1 | -1) => setZoom((z) => {
    const i = ZOOM_STEPS.findIndex((s) => s >= z - 0.001);
    const next = ZOOM_STEPS[Math.min(Math.max((i < 0 ? ZOOM_STEPS.length - 1 : i) + dir, 0), ZOOM_STEPS.length - 1)];
    return next;
  });
  const onCanvasError = useCallback((m: string) => setError(m), []);

  const iconBtn = "flex size-11 items-center justify-center rounded-control hover:bg-surface-2 disabled:opacity-40";

  return (
    <div className="flex h-dvh flex-col bg-bg">
      <header className="flex items-center gap-1 border-b border-line bg-surface px-2 py-1.5 md:px-4">
        <Link to={`/library/${bookId}`} aria-label="Back to book details" className={iconBtn}><ArrowLeft size={18} /></Link>
        <h1 className="min-w-0 flex-1 truncate px-1 text-sm font-medium md:text-base">{book?.title ?? "Loading…"}</h1>
        <div className="flex items-center">
          {view === "book" && (
            <button aria-label={night ? "Use the light page" : "Use the night page"} aria-pressed={night} className={iconBtn} onClick={toggleNight} disabled={!ready}>
              {night ? <Sun size={17} /> : <Moon size={17} />}
            </button>
          )}
          <button aria-label={view === "book" ? "Switch to the classic scrolling view" : "Switch to the book view"} className={iconBtn}
            onClick={() => chooseView(view === "book" ? "classic" : "book")} disabled={!ready}>
            {view === "book" ? <ScrollText size={17} /> : <BookOpen size={17} />}
          </button>
          {view === "classic" && <button aria-label="Fit to width" className={iconBtn} onClick={() => setZoom(1)} disabled={!ready}><Maximize2 size={17} /></button>}
          <button
            aria-label={markedHere ? "Remove bookmark from this page" : "Bookmark this page"} aria-pressed={!!markedHere}
            className={`${iconBtn} ${markedHere ? "text-accent-text" : ""}`} onClick={() => void toggleBookmark()} disabled={!ready}
          >{markedHere ? <BookmarkCheck size={18} /> : <BookmarkIcon size={18} />}</button>
          <Link aria-label="Write a note about this page" to={`/notes/new?book=${bookId}&page=${page}`} className={iconBtn}><NotebookPen size={18} /></Link>
          <button aria-label={`Bookmarks (${bookmarks.length})`} className={iconBtn} onClick={() => setListOpen(true)} disabled={!ready}><List size={18} /></button>
        </div>
      </header>

      {notice && <div role="alert" className="border-b border-line bg-surface-2 px-4 py-2 text-sm">{notice}</div>}

      {conflict && (
        <div role="status" className="flex flex-wrap items-center gap-3 border-b border-line bg-surface-2 px-4 py-2 text-sm">
          <span>You were last on page {conflict.page} on another device.</span>
          <Button variant="primary" onClick={() => { go(conflict.page); setConflict(null); }}>Go to page {conflict.page}</Button>
          <Button variant="ghost" onClick={() => setConflict(null)}>Stay here</Button>
        </div>
      )}

      <div ref={boxRef} id="reader-scroll"
        className={view === "book" && !error && !missing
          ? "flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[radial-gradient(ellipse_at_50%_40%,#2a2350,#0b0a2b_75%)] p-5"
          : "min-h-0 flex-1 overflow-auto p-3 text-center"}>
        {error ? (
          <div role="alert" className="mx-auto mt-16 max-w-md">
            <p className="text-lg font-medium">{error}</p>
            <Link to={`/library/${bookId}`} className="mt-4 inline-block text-accent-text underline">Back to the book</Link>
          </div>
        ) : missing ? (
          <AddPdfHere book={missing} onReady={() => { setMissing(null); setReloadKey((k) => k + 1); }} />
        ) : pdf && view === "book" ? (
          layout ? <BookSpread handle={bookRef} pdf={pdf} total={total} page={page} cols={cols} pageW={layout.pageW} pageH={layout.pageH}
            scale={layout.scale} night={night} onTurn={setPage} onError={onCanvasError} /> : null
        ) : pdf ? (
          <PdfCanvas pdf={pdf} page={page} scale={scale} onError={onCanvasError} />
        ) : (
          <p role="status" className="mt-16 text-muted">Opening book…</p>
        )}
      </div>

      <footer className="flex items-center justify-center gap-2 border-t border-line bg-surface px-2 py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))]">
        {view === "classic" && <button aria-label="Zoom out" className={iconBtn} onClick={() => zoomBy(-1)} disabled={!ready}><ZoomOut size={18} /></button>}
        <button aria-label="Previous page" className={iconBtn} onClick={() => step(-1)} disabled={!ready || page <= 1}><ChevronLeft size={20} /></button>
        <label className="flex items-center gap-2 text-sm">
          <span className="sr-only">Page number</span>
          <input
            key={page} defaultValue={page} inputMode="numeric" aria-label="Page number" disabled={!ready}
            className="h-11 w-16 rounded-control border border-line-strong bg-bg px-2 text-center text-fg"
            onKeyDown={(e) => { if (e.key === "Enter") go(Number((e.target as HTMLInputElement).value)); }}
            onBlur={(e) => { const n = Number(e.target.value); if (n && n !== page) go(n); }}
          />
          <span className="text-muted">of {total || "…"}</span>
        </label>
        <button aria-label="Next page" className={iconBtn} onClick={() => step(1)} disabled={!ready || page >= total}><ChevronRight size={20} /></button>
        {view === "classic" && <button aria-label="Zoom in" className={iconBtn} onClick={() => zoomBy(1)} disabled={!ready}><ZoomIn size={18} /></button>}
      </footer>

      <Dialog open={listOpen} onClose={() => setListOpen(false)} title="Bookmarks">
        <div className="p-5">
          <h2 className="font-display text-xl text-gradient">Bookmarks</h2>
          {bookmarks.length === 0 ? (
            <p className="mt-3 text-sm text-muted">No bookmarks yet. Use the bookmark button to mark a page you want to return to.</p>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {bookmarks.map((b) => (
                <li key={b.id} className="flex items-center gap-2 py-1">
                  <button className="min-h-11 flex-1 rounded-control px-2 text-left hover:bg-surface-2"
                    onClick={() => { go(b.page); setListOpen(false); }}>
                    <span className="font-medium">Page {b.page}</span>{b.label && <span className="text-muted"> — {b.label}</span>}
                  </button>
                  <button aria-label={`Remove bookmark on page ${b.page}`} className={iconBtn} onClick={() => void deleteBookmark(b)}><Trash2 size={16} /></button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 flex justify-end"><Button variant="ghost" onClick={() => setListOpen(false)}>Close</Button></div>
        </div>
      </Dialog>
    </div>
  );
}
