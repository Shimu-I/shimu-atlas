
/** The PDF engine is big, so it is only fetched when a PDF is actually being added, never at app start. */
export async function loadPdfjs() {
  const [pdfjs, worker] = await Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
}

import { extractOutline, type OutlineItem } from "./outline";

const COVER_WIDTH = 360;
export const MAX_PDF_MB = 500;

export class PdfImportError extends Error {}

export interface PdfDetails {
  outline: OutlineItem[];
  pageCount: number;
  title: string | null;
  author: string | null;
  cover: Blob | null;
}

/** Reads page count, title, author and a small cover image from a PDF, all inside the browser. */
export async function readPdfDetails(file: Blob): Promise<PdfDetails> {
  const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  if (String.fromCharCode(...head) !== "%PDF-") throw new PdfImportError("That file is not a PDF.");
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  let doc;
  try { doc = await task.promise; } catch (e) {
    if ((e as { name?: string })?.name === "PasswordException") throw new PdfImportError("Password-protected PDFs are not supported.");
    throw new PdfImportError("This PDF could not be read. It may be damaged.");
  }
  try {
    if (doc.numPages < 1) throw new PdfImportError("This PDF has no pages.");
    const info = ((await doc.getMetadata().catch(() => null))?.info ?? {}) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
    let cover: Blob | null = null;
    try {
      const page = await doc.getPage(1);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(Math.max(COVER_WIDTH / base.width, 0.1), 4) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      await page.render({ canvas, viewport }).promise;
      cover = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.8));
    } catch { cover = null; }   // a missing cover never blocks adding a book
    const outline = await extractOutline(doc);     // the first thing read from a new PDF: its table of contents
    return { outline, pageCount: doc.numPages, title: str(info.Title), author: str(info.Author), cover };
  } finally { void task.destroy(); }
}
