import { loadPdfjs } from "./pdfImport";

const COVER_WIDTH = 480;

export interface PageCover { page: number; blob: Blob; url: string }

/** Finds the box around the picture on a page, ignoring the near-white margin the page was printed with. */
export function contentBox(data: Uint8ClampedArray, w: number, h: number): { x: number; y: number; w: number; h: number } {
  const dark = (i: number) => data[i + 3] > 8 && (data[i] < 245 || data[i + 1] < 245 || data[i + 2] < 245);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (dark((y * w + x) * 4)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
  }
  if (x1 < 0) return { x: 0, y: 0, w, h };
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Renders every page of a "page of covers" PDF into a trimmed JPEG, one per page, inside the browser. */
export async function coversFromPdf(file: Blob, onPage?: (done: number, total: number) => void): Promise<PageCover[]> {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  const out: PageCover[] = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(1400 / base.width, 3) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      await page.render({ canvas, viewport }).promise;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      const box = contentBox(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
      const scale = Math.min(1, COVER_WIDTH / box.w);
      const cut = document.createElement("canvas");
      cut.width = Math.max(1, Math.round(box.w * scale));
      cut.height = Math.max(1, Math.round(box.h * scale));
      cut.getContext("2d")!.drawImage(canvas, box.x, box.y, box.w, box.h, 0, 0, cut.width, cut.height);
      const blob = await new Promise<Blob | null>((res) => cut.toBlob(res, "image/jpeg", 0.85));
      if (blob) out.push({ page: n, blob, url: URL.createObjectURL(blob) });
      onPage?.(n, doc.numPages);
    }
  } finally { void task.destroy(); }
  return out;
}
