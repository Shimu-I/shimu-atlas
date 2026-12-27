import type { PDFDocumentProxy } from "pdfjs-dist";

/** A PDF's own table of contents ("bookmarks" inside the file), turned into plain data. */
export interface OutlineItem { title: string; page: number | null; items: OutlineItem[] }

type Doc = Pick<PDFDocumentProxy, "getOutline" | "getDestination" | "getPageIndex">;
const MAX_ITEMS = 3000;
const MAX_DEPTH = 6;

async function pageOf(doc: Doc, dest: unknown): Promise<number | null> {
  try {
    const d = typeof dest === "string" ? await doc.getDestination(dest) : dest;
    if (!Array.isArray(d) || d.length === 0) return null;
    const target = d[0];
    if (typeof target === "number") return target + 1;
    return (await doc.getPageIndex(target)) + 1;
  } catch { return null; }
}

/** Reads the contents of a PDF. Returns [] when the file has none; never throws. */
export async function extractOutline(doc: Doc): Promise<OutlineItem[]> {
  let count = 0;
  type Raw = { title?: string; dest?: unknown; items?: Raw[] };
  const walk = async (raw: Raw[], depth: number): Promise<OutlineItem[]> => {
    const out: OutlineItem[] = [];
    for (const r of raw) {
      if (count >= MAX_ITEMS) break;
      count++;
      const title = (r.title ?? "").replace(/\s+/g, " ").trim();
      const page = r.dest ? await pageOf(doc, r.dest) : null;
      const kids = depth < MAX_DEPTH && r.items?.length ? await walk(r.items, depth + 1) : [];
      if (title) out.push({ title, page, items: kids });
    }
    return out;
  };
  try {
    const raw = (await doc.getOutline()) as Raw[] | null;
    return raw?.length ? await walk(raw, 1) : [];
  } catch { return []; }
}

export const outlineKey = (id: string) => `atlas.outline.v1.${id}`;

/** The contents are remembered on this device so the panel is instant next time. */
export function loadStoredOutline(key: string): OutlineItem[] | null {
  try {
    const raw = localStorage.getItem(key);
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    return Array.isArray(v) ? (v as OutlineItem[]) : null;
  } catch { return null; }
}

export function storeOutline(key: string, items: OutlineItem[]): void {
  try {
    const text = JSON.stringify(items);
    if (text.length < 400_000) localStorage.setItem(key, text);
  } catch { /* storage full or blocked: the contents are simply read again next time */ }
}

export function flattenOutline(items: OutlineItem[], out: OutlineItem[] = []): OutlineItem[] {
  for (const i of items) { out.push(i); flattenOutline(i.items, out); }
  return out;
}

/** The last entry that starts on or before this page: "where am I in the book". */
export function currentEntry(items: OutlineItem[], page: number): OutlineItem | null {
  let best: OutlineItem | null = null;
  for (const i of flattenOutline(items)) if (i.page !== null && i.page <= page && (!best || i.page >= (best.page ?? 0))) best = i;
  return best;
}
