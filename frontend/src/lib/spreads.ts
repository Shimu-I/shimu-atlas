/** Book-mode page maths. A "spread" is what you see at once: two pages side by side on a wide screen
 *  (the cover sits alone on the right, like a real book), or a single page on a narrow one. */

export type Cols = 1 | 2;

/** Two pages side by side when the reading area is wide enough that they are not much smaller than a
 *  single page would be (so a laptop gets a real open book, a phone or a tall tablet gets one page). */
export function chooseCols(width: number, height: number, pageW = 0.7, pageH = 1, margin = 40): Cols {
  if (width < 700 || height <= 0) return 1;
  const one = Math.min((width - margin) / pageW, (height - margin) / pageH);
  const two = Math.min((width - margin) / (2 * pageW), (height - margin) / pageH);
  return one > 0 && two >= one * 0.7 ? 2 : 1;
}

export function spreadOf(page: number, cols: Cols): number {
  return cols === 2 ? Math.floor(page / 2) : page - 1;
}

export function maxSpread(total: number, cols: Cols): number {
  return cols === 2 ? Math.floor(total / 2) : Math.max(total - 1, 0);
}

/** The page number we report as "where you are" for a spread (its left page, or 1 for the cover). */
export function pageOfSpread(spread: number, cols: Cols): number {
  return cols === 2 ? (spread === 0 ? 1 : spread * 2) : spread + 1;
}

/** Pages shown in a spread; 0 means "nothing here" (before the cover or after the last page). */
export function pagesOf(spread: number, cols: Cols, total: number): { left: number; right: number } {
  if (cols === 1) return { left: 0, right: spread + 1 <= total ? spread + 1 : 0 };
  const left = spread * 2;
  const right = spread * 2 + 1;
  return { left: left >= 1 && left <= total ? left : 0, right: right <= total ? right : 0 };
}

/** The page to land on after turning one spread forward (+1) or back (-1), or null at the ends. */
export function turnTarget(page: number, dir: 1 | -1, cols: Cols, total: number): number | null {
  const next = spreadOf(page, cols) + dir;
  if (next < 0 || next > maxSpread(total, cols)) return null;
  return pageOfSpread(next, cols);
}

/** How far to turn the leaf, 0..1, from how far a pointer was dragged across one page width. */
export function dragProgress(dir: "fwd" | "back", dx: number, pageWidth: number): number {
  const raw = (dir === "fwd" ? -dx : dx) / Math.max(pageWidth, 1);
  return Math.min(Math.max(raw, 0), 1);
}
