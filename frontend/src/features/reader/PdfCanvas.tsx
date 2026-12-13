import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";

/** Draws one page. `scale` is relative to the page's natural size; the canvas is sharp on high-density screens. */
export function PdfCanvas({ pdf, page, scale, onError }: {
  pdf: PDFDocumentProxy; page: number; scale: number; onError: (m: string) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    let task: RenderTask | undefined;
    let cancelled = false;
    setBusy(true);
    (async () => {
      try {
        const p = await pdf.getPage(page);
        if (cancelled || !ref.current) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = p.getViewport({ scale: scale * dpr });
        const canvas = ref.current;
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
        canvas.style.height = `${Math.floor(viewport.height / dpr)}px`;
        task = p.render({ canvas, viewport });
        await task.promise;
        if (!cancelled) setBusy(false);
      } catch (e) {
        const name = (e as { name?: string })?.name;
        if (name !== "RenderingCancelledException" && !cancelled) onError("This page could not be displayed.");
      }
    })();
    return () => { cancelled = true; task?.cancel(); };
  }, [pdf, page, scale, onError]);

  return (
    <div className="relative inline-block bg-white shadow-lg" aria-busy={busy}>
      <canvas ref={ref} role="img" aria-label={`Page ${page}`} className="block" />
      {busy && <div role="status" className="absolute inset-0 flex items-center justify-center text-sm text-neutral-500">Loading page…</div>}
    </div>
  );
}
