import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type PointerEvent, type Ref } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { BookPage } from "./BookPage";
import { prefetchBitmaps } from "../../lib/pageBitmaps";
import { dragProgress, maxSpread, pageOfSpread, pagesOf, spreadOf, type Cols } from "../../lib/spreads";

export type BookHandle = { turn: (dir: 1 | -1) => boolean };
type Dir = "fwd" | "back";

const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The open book. It shows the pages of one spread and turns a paper leaf when you move to the next or
 *  previous spread: by click on a page edge, by dragging the edge, by swiping (touch), or from the keyboard
 *  (through the `turn` handle). The leaf is moved directly in the DOM each frame, so React does no work
 *  while the page is turning. */
export function BookSpread({ pdf, total, page, cols, pageW, pageH, scale, night, onTurn, onError, handle }: {
  pdf: PDFDocumentProxy; total: number; page: number; cols: Cols; pageW: number; pageH: number; scale: number;
  night: boolean; onTurn: (page: number) => void; onError: (m: string) => void; handle?: Ref<BookHandle>;
}) {
  const [shown, setShown] = useState(() => spreadOf(page, cols));
  const [flip, setFlip] = useState<{ dir: Dir } | null>(null);
  const shownRef = useRef(shown);
  const tRef = useRef(0);               // how far the leaf has turned, 0..1
  const auto = useRef(false);           // true when the turn plays by itself (not following a finger)
  const raf = useRef(0);
  const drag = useRef<{ dir: Dir | null; x: number; y: number; moved: boolean; lastX: number; lastTime: number; v: number } | null>(null);
  const leafRef = useRef<HTMLDivElement>(null);
  const castL = useRef<HTMLDivElement>(null);
  const castR = useRef<HTMLDivElement>(null);
  const last = maxSpread(total, cols);
  const width = cols * pageW;

  useEffect(() => { shownRef.current = shown; }, [shown]);

  // A different layout (phone turned sideways, window resized) keeps you on the same page.
  useEffect(() => {
    if (flip) return;
    const s = Math.min(spreadOf(page, cols), last);
    if (s !== shownRef.current && Math.abs(s - shownRef.current) > 1) setShown(s);
  }, [cols, last]);

  const canTurn = useCallback((dir: Dir) => {
    const next = shownRef.current + (dir === "fwd" ? 1 : -1);
    return next >= 0 && next <= last;
  }, [last]);

  const apply = useCallback(() => {
    const leaf = leafRef.current;
    const t = tRef.current;
    const dir = (leaf?.dataset.dir as Dir | undefined) ?? "fwd";
    const progress = dir === "fwd" ? t : 1 - t;        // how far the leaf is across the book, 0 = right, 1 = left
    if (leaf) {
      leaf.style.transform = `rotateY(${-180 * progress}deg)`;
      leaf.style.setProperty("--shade", String(0.9 * Math.sin(Math.PI * progress)));
    }
    const s = Math.sin(Math.PI * progress);
    if (castR.current) castR.current.style.opacity = String(0.55 * s * (1 - progress));
    if (castL.current) castL.current.style.opacity = String(0.55 * s * progress);
  }, []);

  const animate = useCallback((to: 0 | 1, ms: number, done: () => void) => {
    cancelAnimationFrame(raf.current);
    const from = tRef.current;
    if (reducedMotion() || from === to) { tRef.current = to; apply(); done(); return; }
    const start = performance.now();
    const dur = Math.max(140, ms * Math.abs(to - from));
    const step = (now: number) => {
      const k = Math.min((now - start) / dur, 1);
      tRef.current = from + (to - from) * ease(k);
      apply();
      if (k < 1) raf.current = requestAnimationFrame(step); else done();
    };
    raf.current = requestAnimationFrame(step);
  }, [apply]);

  const finish = useCallback((dir: Dir, committed: boolean) => {
    let target = shownRef.current;
    if (committed) target += dir === "fwd" ? 1 : -1;
    tRef.current = 0;
    setShown(target);
    shownRef.current = target;
    setFlip(null);
    if (committed) onTurn(pageOfSpread(target, cols));
  }, [cols, onTurn]);

  const begin = useCallback((dir: Dir, byItself: boolean) => {
    if (flip || !canTurn(dir)) return false;
    auto.current = byItself;
    tRef.current = 0;
    setFlip({ dir });
    return true;
  }, [flip, canTurn]);

  // As soon as the leaf exists, put it at its starting angle and, for self-playing turns, let it go.
  useLayoutEffect(() => {
    if (!flip) return;
    apply();
    if (auto.current) animate(1, 720, () => finish(flip.dir, true));
  }, [flip]);

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  // The page number changed from outside (page box, bookmarks, "go to page"): turn if it is the
  // neighbouring spread, otherwise just jump there.
  useEffect(() => {
    if (flip) return;
    const s = Math.min(spreadOf(page, cols), last);
    const cur = shownRef.current;
    if (s === cur) return;
    if (s === cur + 1) begin("fwd", true);
    else if (s === cur - 1) begin("back", true);
    else { setShown(s); shownRef.current = s; }
  }, [page, flip, cols, last, begin]);

  useImperativeHandle(handle, () => ({
    turn: (dir) => {
      if (flip) return false;
      const d: Dir = dir === 1 ? "fwd" : "back";
      if (!canTurn(d)) return false;
      const target = pageOfSpread(shownRef.current + dir, cols);
      begin(d, true);
      onTurn(target);        // the parent learns the new page at once, so progress saving and bookmarks follow
      return true;
    },
  }), [flip, canTurn, begin, cols, onTurn]);

  // Draw the neighbouring pages in advance so the next turn is instant.
  useEffect(() => {
    const near = [shown, shown + 1, shown - 1, shown + 2, shown - 2]
      .filter((s) => s >= 0 && s <= last)
      .flatMap((s) => { const p = pagesOf(s, cols, total); return [p.left, p.right]; })
      .filter((p) => p >= 1);
    return prefetchBitmaps(pdf, near, scale);
  }, [pdf, shown, cols, last, total, scale]);

  // ---- pointer: drag a page edge (mouse), or swipe anywhere (touch) ----
  const startDrag = (e: PointerEvent<HTMLElement>, dir: Dir | null) => {
    if (flip || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { dir, x: e.clientX, y: e.clientY, moved: false, lastX: e.clientX, lastTime: performance.now(), v: 0 };
  };
  const moveDrag = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (!d.moved) {
      if (Math.abs(dx) < 8) return;
      if (d.dir === null) {
        if (Math.abs(e.clientY - d.y) > Math.abs(dx)) { drag.current = null; return; }   // a vertical gesture, not a turn
        d.dir = dx < 0 ? "fwd" : "back";
      }
      if (!begin(d.dir, false)) { drag.current = null; return; }
      d.moved = true;
    }
    const now = performance.now();
    const dt = Math.max(now - d.lastTime, 1);
    d.v = ((e.clientX - d.lastX) / dt) * (d.dir === "fwd" ? -1 : 1);   // toward finishing the turn is positive
    d.lastX = e.clientX; d.lastTime = now;
    tRef.current = dragProgress(d.dir!, dx, pageW);
    apply();
  };
  const endDrag = (e: PointerEvent<HTMLElement>, cancelled = false) => {
    const d = drag.current;
    drag.current = null;
    if (!d || !d.dir) return;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    const dir = d.dir;
    if (!d.moved) {                       // a plain tap on a page edge turns the page
      if (!cancelled) {
        if (begin(dir, true)) onTurn(pageOfSpread(shownRef.current + (dir === "fwd" ? 1 : -1), cols));
      }
      return;
    }
    const commit = !cancelled && (tRef.current > 0.35 || (d.v > 0.5 && tRef.current > 0.15));
    animate(commit ? 1 : 0, 480, () => finish(dir, commit));
  };

  // ---- what is drawn where ----
  const cur = pagesOf(shown, cols, total);
  const nxt = flip?.dir === "fwd" ? pagesOf(shown + 1, cols, total) : null;
  const prv = flip?.dir === "back" ? pagesOf(shown - 1, cols, total) : null;
  const leftPage = prv ? prv.left : cur.left;
  const rightPage = nxt ? nxt.right : cur.right;
  const leafFront = nxt ? cur.right : prv ? prv.right : 0;
  const leafBack = nxt ? nxt.left : prv ? cur.left : 0;
  const rightX = (cols - 1) * pageW;
  const pageProps = { pdf, scale, width: pageW, height: pageH, night, onError };
  const paper = night ? "#15131f" : "#fdfaf3";

  return (
    <div
      className="relative"
      style={{ width, height: pageH, perspective: "2600px", touchAction: "pan-y" }}
      onPointerDown={(e) => { if (e.pointerType === "touch") startDrag(e, null); }}
      onPointerMove={moveDrag}
      onPointerUp={(e) => endDrag(e)}
      onPointerCancel={(e) => endDrag(e, true)}
    >
      <div aria-hidden className="pointer-events-none absolute inset-0 rounded-[3px] shadow-[0_28px_60px_-18px_rgba(0,0,0,0.65),0_6px_18px_rgba(0,0,0,0.35)]" />
      {cols === 2 && <div className="absolute left-0 top-0 z-[1]" style={{ background: paper }}><BookPage {...pageProps} page={leftPage} /></div>}
      <div className="absolute top-0 z-[1]" style={{ left: rightX, background: paper }}><BookPage {...pageProps} page={rightPage} /></div>

      {cols === 2 && (
        <div aria-hidden className="pointer-events-none absolute top-0 z-[2] h-full"
          style={{ left: pageW - pageW * 0.05, width: pageW * 0.1, background: "linear-gradient(to right, transparent, rgba(0,0,0,0.16) 46%, rgba(0,0,0,0.30) 50%, rgba(0,0,0,0.12) 56%, transparent)" }} />
      )}
      {cols === 1 && (
        <div aria-hidden className="pointer-events-none absolute left-0 top-0 z-[2] h-full"
          style={{ width: pageW * 0.04, background: "linear-gradient(to right, rgba(0,0,0,0.22), transparent)" }} />
      )}

      {flip && (
        <>
          {cols === 2 && <div ref={castL} aria-hidden className="pointer-events-none absolute left-0 top-0 z-[3] opacity-0"
            style={{ width: pageW, height: pageH, background: "linear-gradient(to left, rgba(0,0,0,0.6), transparent 75%)" }} />}
          <div ref={castR} aria-hidden className="pointer-events-none absolute top-0 z-[3] opacity-0"
            style={{ left: rightX, width: pageW, height: pageH, background: "linear-gradient(to right, rgba(0,0,0,0.6), transparent 75%)" }} />
          <div
            ref={leafRef} data-dir={flip.dir} data-testid="leaf"
            className="pointer-events-none absolute top-0 z-[5]"
            style={{ left: rightX, width: pageW, height: pageH, transformOrigin: "left center", transformStyle: "preserve-3d", willChange: "transform" }}
          >
            <div className="absolute inset-0" style={{ backfaceVisibility: "hidden", background: paper }}>
              <BookPage {...pageProps} page={leafFront} />
              <div className="absolute inset-0" style={{ opacity: "var(--shade, 0)", background: "linear-gradient(to right, rgba(0,0,0,0.05), rgba(0,0,0,0.45))" }} />
            </div>
            <div className="absolute inset-0" style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)", background: paper }}>
              <BookPage {...pageProps} page={leafBack} />
              <div className="absolute inset-0" style={{ opacity: "var(--shade, 0)", background: "linear-gradient(to left, rgba(0,0,0,0.05), rgba(0,0,0,0.45))" }} />
            </div>
          </div>
        </>
      )}

      {shown > 0 && (
        <button type="button" tabIndex={-1} aria-label="Previous pages" data-testid="edge-back"
          className="group absolute left-0 top-0 z-10 flex h-full cursor-w-resize items-center justify-start"
          style={{ width: Math.max(pageW * 0.16, 36), pointerEvents: flip ? "none" : "auto" }}
          onPointerDown={(e) => startDrag(e, "back")}>
          <ChevronLeft aria-hidden className="ml-1 rounded-full bg-black/40 p-1 text-white opacity-0 transition-opacity group-hover:opacity-100" size={28} />
        </button>
      )}
      {shown < last && (
        <button type="button" tabIndex={-1} aria-label="Next pages" data-testid="edge-next"
          className="group absolute right-0 top-0 z-10 flex h-full cursor-e-resize items-center justify-end"
          style={{ width: Math.max(pageW * 0.16, 36), pointerEvents: flip ? "none" : "auto" }}
          onPointerDown={(e) => startDrag(e, "fwd")}>
          <ChevronRight aria-hidden className="mr-1 rounded-full bg-black/40 p-1 text-white opacity-0 transition-opacity group-hover:opacity-100" size={28} />
        </button>
      )}
    </div>
  );
}
