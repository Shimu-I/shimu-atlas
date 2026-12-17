import { useEffect, useRef, useState } from "react";
import { TextLayer, type PDFDocumentProxy, type RenderTask } from "pdfjs-dist";
import "./textLayer.css";

/** Draws one page plus an invisible text layer on top (so text can be selected and copied).
 *  `scale` is relative to the page's natural size; the canvas is sharp on high-density screens. */
export function PdfCanvas({ pdf, page, scale, onError }: {
  pdf: PDFDocumentProxy; page: number; scale: number; onError: (m: string) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    let task: RenderTask | undefined;
    let layer: TextLayer | undefined;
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
        if (cancelled) return;
        setBusy(false);
        // Warm up the next page (parse it in the background) so turning the page feels instant.
        if (page < pdf.numPages) void pdf.getPage(page + 1).then((n) => n.getOperatorList()).catch(() => undefined);

        // Text layer: failing here must never hide the page itself.
        const box = textRef.current;
        if (box) {
          box.replaceChildren();
          const cssViewport = p.getViewport({ scale });
          box.style.width = `${Math.floor(cssViewport.width)}px`;
          box.style.height = `${Math.floor(cssViewport.height)}px`;
          box.style.setProperty("--total-scale-factor", String(scale));
          layer = new TextLayer({ textContentSource: p.streamTextContent(), container: box, viewport: cssViewport });
          await layer.render().catch(() => undefined);
        }
      } catch (e) {
        const name = (e as { name?: string })?.name;
        if (name !== "RenderingCancelledException" && !cancelled) onError("This page could not be displayed.");
      }
    })();
    return () => { cancelled = true; task?.cancel(); layer?.cancel(); };
  }, [pdf, page, scale, onError]);

  return (
    <div className="relative inline-block bg-white shadow-lg" aria-busy={busy}>
      <canvas ref={ref} role="img" aria-label={`Page ${page}`} className="block" />
      <div ref={textRef} className="textLayer" data-testid="text-layer" />
      {busy && <div role="status" className="absolute inset-0 flex items-center justify-center text-sm text-neutral-500">Loading page…</div>}
    </div>
  );
}
