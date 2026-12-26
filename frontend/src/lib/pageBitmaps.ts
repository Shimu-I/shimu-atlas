import type { PDFDocumentProxy } from "pdfjs-dist";

/** A small cache of already-drawn pages. Turning a page then costs nothing: the neighbouring pages are
 *  drawn quietly in advance, and the book just copies the finished picture onto the screen. */

const MAX_PAGES = 18;
const cache = new Map<string, HTMLCanvasElement>();            // insertion order = least recently used first
const inflight = new Map<string, Promise<HTMLCanvasElement>>();

export function pixelRatio(): number {
  return Math.min(window.devicePixelRatio || 1, 2);
}

function keyOf(pdf: PDFDocumentProxy, page: number, scale: number): string {
  return `${pdf.fingerprints?.[0] ?? "pdf"}:${page}:${scale.toFixed(3)}:${pixelRatio()}`;
}

export function peekBitmap(pdf: PDFDocumentProxy, page: number, scale: number): HTMLCanvasElement | undefined {
  const k = keyOf(pdf, page, scale);
  const hit = cache.get(k);
  if (hit) { cache.delete(k); cache.set(k, hit); }
  return hit;
}

export function renderBitmap(pdf: PDFDocumentProxy, page: number, scale: number): Promise<HTMLCanvasElement> {
  const k = keyOf(pdf, page, scale);
  const hit = peekBitmap(pdf, page, scale);
  if (hit) return Promise.resolve(hit);
  const running = inflight.get(k);
  if (running) return running;
  const job = (async () => {
    const p = await pdf.getPage(page);
    const viewport = p.getViewport({ scale: scale * pixelRatio() });
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    await p.render({ canvas, viewport }).promise;
    cache.set(k, canvas);
    while (cache.size > MAX_PAGES) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      const gone = cache.get(oldest);
      cache.delete(oldest);
      if (gone) { gone.width = 0; gone.height = 0; }   // free the picture memory straight away
    }
    return canvas;
  })().finally(() => inflight.delete(k));
  inflight.set(k, job);
  return job;
}

/** Draw pages in advance, one after another, while the browser is idle. Returns a function that stops it. */
export function prefetchBitmaps(pdf: PDFDocumentProxy, pages: number[], scale: number): () => void {
  let stopped = false;
  const idle = (fn: () => void) =>
    typeof requestIdleCallback === "function" ? requestIdleCallback(fn, { timeout: 600 }) : window.setTimeout(fn, 60);
  (async () => {
    for (const p of pages) {
      if (stopped) return;
      if (peekBitmap(pdf, p, scale)) continue;
      await new Promise<void>((r) => idle(r));
      if (stopped) return;
      await renderBitmap(pdf, p, scale).catch(() => undefined);
    }
  })();
  return () => { stopped = true; };
}

export function clearBitmaps(): void {
  for (const c of cache.values()) { c.width = 0; c.height = 0; }
  cache.clear();
}
