import { getDeviceFile } from "../lib/deviceFiles";
import { AddPdfHere } from "../features/reader/AddPdfHere";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import "../features/reader/readerScene.css";
import { Trash2, X } from "lucide-react";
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
import { usePaper, useStored, PAPERS } from "../lib/readerPrefs";
import { BottomBar, LeftRail, TopBar } from "../features/reader/ReaderChrome";
import { ReaderPanels } from "../features/reader/ReaderPanels";
import { ContentsPanel } from "../features/reader/ContentsPanel";
import { extractOutline, loadStoredOutline, outlineKey, storeOutline, type OutlineItem } from "../lib/outline";

type View = "book" | "classic";
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode: fine */ } };

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

function useMinWidth(px: number) {
  const q = `(min-width: ${px}px)`;
  const [on, setOn] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const f = () => setOn(mq.matches);
    mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, [q]);
  return on;
}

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
  const [paper, setPaper] = usePaper();
  const [focus, setFocus] = useState(false);
  const [contentsPref, setContentsPref] = useStored<"1" | "0">("atlas.reader.contents", window.innerWidth >= 1700 ? "1" : "0", ["1", "0"]);
  const [contentsSheet, setContentsSheet] = useState(false);
  const [outline, setOutline] = useState<OutlineItem[] | null>(null);
  const [outlineLoading, setOutlineLoading] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [sheet, setSheet] = useState(false);      // the side panels as a pop-up on narrower screens
  const [show, setShow] = useState({ notes: true, settings: true, insights: true });
  useEffect(() => {
    const on = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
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
  // The contents come from the PDF itself; they are remembered on this device after the first read.
  const outlineId = book?.pdf?.sha256 ?? `book-${bookId}`;
  useEffect(() => {
    if (!pdf) return;
    const key = outlineKey(outlineId);
    const stored = loadStoredOutline(key);
    if (stored) { setOutline(stored); return; }
    let dead = false;
    setOutlineLoading(true);
    extractOutline(pdf).then((items) => { if (dead) return; storeOutline(key, items); setOutline(items); }).finally(() => { if (!dead) setOutlineLoading(false); });
    return () => { dead = true; };
  }, [pdf, outlineId]);
  const isWide = useMinWidth(1024);
  const roomForBoth = useMinWidth(1700);       // contents + notes panels + a full two-page spread
  const toggleContents = () => { if (isWide) setContentsPref(contentsPref === "1" ? "0" : "1"); else setContentsSheet(true); };
  const contentsOpen = isWide && contentsPref === "1";
  const paperIsDark = paper === "midnight";
  const toggleTheme = () => setPaper(paperIsDark ? "classic" : "midnight");
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen?.();
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  };
  const percent = total > 0 ? Math.min(100, Math.round((page / total) * 100)) : 0;
  const panels = (
    <ReaderPanels bookId={bookId} page={page} total={total} bookmarks={bookmarks.length} percent={percent}
      paper={paper} onPaper={setPaper} focus={focus} onFocus={setFocus}
      show={show} onHide={(k) => setShow((v) => ({ ...v, [k]: false }))} />
  );

  const cols = chooseCols(boxWidth, boxHeight, natural ?? 0.7, naturalH ?? 1);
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
    <div className="reader-scene relative h-dvh overflow-hidden">
      <div className="relative z-10 flex h-full gap-4 p-3 md:p-4">
        {!focus && <LeftRail compact={contentsOpen} />}
        {!focus && contentsOpen && (
          <aside aria-label="Contents panel" className="hidden w-72 shrink-0 lg:block">
            <ContentsPanel outline={outline} loading={outlineLoading} page={page} onGo={go} onClose={() => setContentsPref("0")} />
          </aside>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          {!focus ? (
            <TopBar
              libraryHref={`/library/${bookId}`} ready={ready} view={view}
              onView={() => chooseView(view === "book" ? "classic" : "book")}
              paperIsDark={paperIsDark} onToggleTheme={toggleTheme} fullscreen={fullscreen} onFullscreen={toggleFullscreen}
              onSettings={() => setSheet(true)} marked={!!markedHere} onBookmark={() => void toggleBookmark()}
              noteHref={`/notes/new?book=${bookId}&page=${page}`} bookmarkCount={bookmarks.length} onBookmarks={() => setListOpen(true)}
              zoom={view === "classic" ? { out: () => zoomBy(-1), in: () => zoomBy(1) } : undefined}
              contentsOpen={contentsOpen} onContents={toggleContents}
            />
          ) : (
            <button className="scene-card scene-btn absolute right-4 top-4 z-20 gap-2 px-4 text-sm" onClick={() => setFocus(false)}>
              <X aria-hidden size={16} /> Leave focus mode
            </button>
          )}
          <h1 className="sr-only">{book?.title ?? "Loading…"}</h1>

          {notice && <div role="alert" className="scene-card rounded-xl px-4 py-2 text-sm">{notice}</div>}
          {conflict && (
            <div role="status" className="scene-card flex flex-wrap items-center gap-3 rounded-xl px-4 py-2 text-sm">
              <span>You were last on page {conflict.page} on another device.</span>
              <Button variant="primary" onClick={() => { go(conflict.page); setConflict(null); }}>Go to page {conflict.page}</Button>
              <Button variant="ghost" className="!text-white" onClick={() => setConflict(null)}>Stay here</Button>
            </div>
          )}

          <div ref={boxRef} id="reader-scroll"
            className={view === "book" && !error && !missing
              ? "flex min-h-0 flex-1 items-center justify-center overflow-hidden px-4 py-5"
              : "flex min-h-0 flex-1 items-start justify-center overflow-auto p-1"}>
            {error ? (
              <div role="alert" className="glass mx-auto mt-16 max-w-md rounded-panel p-6 text-fg">
                <p className="text-lg font-medium">{error}</p>
                <Link to={`/library/${bookId}`} className="mt-4 inline-block text-accent-text underline">Back to the book</Link>
              </div>
            ) : missing ? (
              <div className="glass m-auto max-w-lg rounded-panel p-2 text-fg">
                <AddPdfHere book={missing} onReady={() => { setMissing(null); setReloadKey((k) => k + 1); }} />
              </div>
            ) : pdf && view === "book" ? (
              layout ? <BookSpread handle={bookRef} pdf={pdf} total={total} page={page} cols={cols} pageW={layout.pageW} pageH={layout.pageH}
                scale={layout.scale} paper={paper} onTurn={setPage} onError={onCanvasError} /> : null
            ) : pdf ? (
              <div className="rounded-sm shadow-2xl" style={{ background: PAPERS[paper].sheet }}>
                <PdfCanvas pdf={pdf} page={page} scale={scale} onError={onCanvasError} />
              </div>
            ) : (
              <p role="status" className="scene-muted mt-16">Opening book…</p>
            )}
          </div>

          {!focus && <BottomBar page={page} total={total} ready={ready} percent={percent}
            onPrev={() => step(-1)} onNext={() => step(1)} onGo={go} />}
        </div>
        {!focus && !(contentsOpen && !roomForBoth) && <aside aria-label="Reading panels" className="hidden w-72 shrink-0 flex-col gap-3 overflow-y-auto xl:flex">{panels}</aside>}
      </div>

      <Dialog open={contentsSheet} onClose={() => setContentsSheet(false)} title="Contents" className="lg:hidden !bg-[#17101c] !border-white/10">
        <div className="reader-scene h-[75dvh] !bg-none !bg-[#17101c] p-3">
          <ContentsPanel outline={outline} loading={outlineLoading} page={page} onGo={(n) => { go(n); setContentsSheet(false); }} onClose={() => setContentsSheet(false)} />
        </div>
      </Dialog>

      <Dialog open={sheet} onClose={() => setSheet(false)} title="Reading panels" className="xl:hidden !bg-[#17101c] !border-white/10">
        <div className="reader-scene flex max-h-[80dvh] flex-col gap-3 overflow-y-auto !bg-none !bg-[#17101c] p-4">{panels}</div>
      </Dialog>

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
