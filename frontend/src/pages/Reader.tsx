import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, ChevronLeft, ChevronRight, Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import * as pdfjs from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { api, ApiError } from "../lib/api";
import type { Book } from "../lib/books";
import { getProgress, saveProgress, type Progress } from "../lib/progress";
import { Button } from "../components/ui/Button";
import { PdfCanvas } from "../features/reader/PdfCanvas";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

export function ReaderPage() {
  const { id } = useParams();
  const bookId = Number(id);
  const [book, setBook] = useState<Book | null>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);            // multiplier on top of "fit width"
  const [natural, setNatural] = useState<number | null>(null);   // page-1 width at scale 1
  const [boxWidth, setBoxWidth] = useState(0);
  const [conflict, setConflict] = useState<Progress | null>(null);
  const [ready, setReady] = useState(false);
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
        const [b, prog] = await Promise.all([api<Book>(`/api/books/${bookId}`), getProgress(bookId)]);
        if (dead) return;
        setBook(b);
        if (!b.pdf) { setError("This book has no PDF to read."); return; }
        if (prog) { revision.current = prog.revision; setPage(Math.min(prog.page, b.pdf.page_count)); }
        task = pdfjs.getDocument({ url: `/api/books/${bookId}/file`, withCredentials: true });
        const doc = await task.promise;
        if (dead) return;
        const first = await doc.getPage(1);
        setNatural(first.getViewport({ scale: 1 }).width);
        setPdf(doc);
        setReady(true);
      } catch (e) {
        if (dead) return;
        setError(e instanceof ApiError && e.status === 404 ? "That book was not found." : "This PDF could not be opened. Check that your Atlas server is running, then try again.");
      }
    })();
    return () => { dead = true; void task?.destroy(); };
  }, [bookId]);

  // Width of the reading area, for "fit to width".
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBoxWidth(el.clientWidth));
    ro.observe(el);
    setBoxWidth(el.clientWidth);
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
    const hide = () => { if (document.visibilityState === "hidden") void flush(true); };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", hide);
    return () => { document.removeEventListener("visibilitychange", hide); window.removeEventListener("pagehide", hide); void flush(true); };
  }, [flush]);

  const total = book?.pdf?.page_count ?? 0;
  const go = useCallback((n: number) => setPage((p) => Math.min(Math.max(1, Math.round(n) || p), Math.max(total, 1))), [total]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA") return;
      if (e.key === "ArrowRight" || e.key === "PageDown") go(page + 1);
      else if (e.key === "ArrowLeft" || e.key === "PageUp") go(page - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, page]);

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
          <button aria-label="Zoom out" className={iconBtn} onClick={() => zoomBy(-1)} disabled={!ready}><ZoomOut size={18} /></button>
          <button aria-label="Fit to width" className={iconBtn} onClick={() => setZoom(1)} disabled={!ready}><Maximize2 size={17} /></button>
          <button aria-label="Zoom in" className={iconBtn} onClick={() => zoomBy(1)} disabled={!ready}><ZoomIn size={18} /></button>
        </div>
      </header>

      {conflict && (
        <div role="status" className="flex flex-wrap items-center gap-3 border-b border-line bg-surface-2 px-4 py-2 text-sm">
          <span>You were last on page {conflict.page} on another device.</span>
          <Button variant="primary" onClick={() => { go(conflict.page); setConflict(null); }}>Go to page {conflict.page}</Button>
          <Button variant="ghost" onClick={() => setConflict(null)}>Stay here</Button>
        </div>
      )}

      <div ref={boxRef} className="min-h-0 flex-1 overflow-auto p-3 text-center" id="reader-scroll">
        {error ? (
          <div role="alert" className="mx-auto mt-16 max-w-md">
            <p className="text-lg font-medium">{error}</p>
            <Link to={`/library/${bookId}`} className="mt-4 inline-block text-accent-text underline">Back to the book</Link>
          </div>
        ) : pdf ? (
          <PdfCanvas pdf={pdf} page={page} scale={scale} onError={onCanvasError} />
        ) : (
          <p role="status" className="mt-16 text-muted">Opening book…</p>
        )}
      </div>

      <footer className="flex items-center justify-center gap-2 border-t border-line bg-surface px-2 py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))]">
        <button aria-label="Previous page" className={iconBtn} onClick={() => go(page - 1)} disabled={!ready || page <= 1}><ChevronLeft size={20} /></button>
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
        <button aria-label="Next page" className={iconBtn} onClick={() => go(page + 1)} disabled={!ready || page >= total}><ChevronRight size={20} /></button>
      </footer>
    </div>
  );
}
