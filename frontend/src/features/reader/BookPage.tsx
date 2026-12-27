import { memo, useLayoutEffect, useRef } from "react";
import { TextLayer, type PDFDocumentProxy } from "pdfjs-dist";
import { peekBitmap, pixelRatio, renderBitmap } from "../../lib/pageBitmaps";
import { PAPERS, type PaperTheme } from "../../lib/readerPrefs";
import "./textLayer.css";

/** One page of the book: the picture (copied from the cache, so it appears instantly when it was drawn
 *  in advance) with the invisible text layer on top so words can still be selected and copied.
 *  `page` 0 means "no page here" and renders nothing. */
export const BookPage = memo(function BookPage({ pdf, page, scale, width, height, paper, onError }: {
  pdf: PDFDocumentProxy; page: number; scale: number; width: number; height: number; paper: PaperTheme;
  onError: (m: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (page < 1) return;
    let cancelled = false;
    let layer: TextLayer | undefined;

    const paint = (bitmap: HTMLCanvasElement): boolean => {
      const canvas = canvasRef.current;
      if (!canvas || bitmap.width === 0) return false;
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      // Each page keeps its own true size (top-left on the sheet), so the text layer lines up exactly.
      canvas.style.width = `${bitmap.width / pixelRatio()}px`;
      canvas.style.height = `${bitmap.height / pixelRatio()}px`;
      canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
      return true;
    };

    const addText = async () => {
      const box = textRef.current;
      if (!box || cancelled) return;
      try {
        const p = await pdf.getPage(page);
        if (cancelled) return;
        const viewport = p.getViewport({ scale });
        box.replaceChildren();
        box.style.width = `${Math.floor(viewport.width)}px`;
        box.style.height = `${Math.floor(viewport.height)}px`;
        box.style.setProperty("--total-scale-factor", String(scale));
        layer = new TextLayer({ textContentSource: p.streamTextContent(), container: box, viewport });
        await layer.render().catch(() => undefined);   // text is a bonus: never hide the page because of it
      } catch { /* ignore */ }
    };

    const cached = peekBitmap(pdf, page, scale);
    if (cached && paint(cached)) {
      void addText();
    } else {
      // Not drawn yet: show a clean sheet rather than the previous page while it loads.
      const c = canvasRef.current;
      c?.getContext("2d")?.clearRect(0, 0, c.width, c.height);
      textRef.current?.replaceChildren();
      renderBitmap(pdf, page, scale)
        .then((b) => { if (!cancelled && paint(b)) void addText(); })
        .catch((e) => {
          const name = (e as { name?: string })?.name;
          if (!cancelled && name !== "RenderingCancelledException") onError("This page could not be displayed.");
        });
    }
    return () => { cancelled = true; layer?.cancel(); };
  }, [pdf, page, scale, onError]);

  if (page < 1) return <div style={{ width, height }} aria-hidden />;
  return (
    <div className="relative overflow-hidden" style={{ width, height, background: PAPERS[paper].sheet }} data-page={page}>
      <canvas
        ref={canvasRef} role="img" aria-label={`Page ${page}`}
        className={`block ${PAPERS[paper].blend ? "mix-blend-multiply" : ""}`}
        style={{ filter: PAPERS[paper].filter }}
      />
      <div ref={textRef} className="textLayer" data-testid="text-layer" />
    </div>
  );
});

