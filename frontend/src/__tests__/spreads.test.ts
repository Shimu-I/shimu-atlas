import { describe, expect, it } from "vitest";
import { chooseCols, dragProgress, maxSpread, pageOfSpread, pagesOf, spreadOf, turnTarget } from "../lib/spreads";

describe("book spreads", () => {
  it("uses two pages only on a wide landscape area", () => {
    expect(chooseCols(1400, 800, 420, 595)).toBe(2);
    expect(chooseCols(1000, 860, 420, 595)).toBe(2);   // laptop with side panels open
    expect(chooseCols(800, 1100, 420, 595)).toBe(1);   // tall tablet
    expect(chooseCols(390, 700, 420, 595)).toBe(1);    // phone
  });

  it("puts the cover alone on the right and then pairs 2-3, 4-5 ...", () => {
    expect(pagesOf(0, 2, 10)).toEqual({ left: 0, right: 1 });
    expect(pagesOf(1, 2, 10)).toEqual({ left: 2, right: 3 });
    expect(pagesOf(5, 2, 10)).toEqual({ left: 10, right: 0 });   // even page count: last page sits alone on the left
    expect(pagesOf(4, 2, 9)).toEqual({ left: 8, right: 9 });
  });

  it("maps pages to spreads and back", () => {
    for (const total of [1, 2, 9, 10, 296]) {
      for (const cols of [1, 2] as const) {
        for (let p = 1; p <= total; p++) {
          const s = spreadOf(p, cols);
          expect(s).toBeGreaterThanOrEqual(0);
          expect(s).toBeLessThanOrEqual(maxSpread(total, cols));
          const { left, right } = pagesOf(s, cols, total);
          expect([left, right]).toContain(p);            // the page really is on that spread
          expect(spreadOf(pageOfSpread(s, cols), cols)).toBe(s);
        }
      }
    }
  });

  it("turns one spread at a time and stops at both ends", () => {
    expect(turnTarget(1, 1, 2, 10)).toBe(2);
    expect(turnTarget(2, 1, 2, 10)).toBe(4);
    expect(turnTarget(3, 1, 2, 10)).toBe(4);
    expect(turnTarget(2, -1, 2, 10)).toBe(1);
    expect(turnTarget(4, -1, 2, 10)).toBe(2);
    expect(turnTarget(1, -1, 2, 10)).toBeNull();
    expect(turnTarget(10, 1, 2, 10)).toBeNull();
    expect(turnTarget(5, 1, 1, 10)).toBe(6);
    expect(turnTarget(10, 1, 1, 10)).toBeNull();
    expect(turnTarget(1, -1, 1, 10)).toBeNull();
  });

  it("turns the leaf as far as the pointer was dragged", () => {
    expect(dragProgress("fwd", -150, 300)).toBeCloseTo(0.5);
    expect(dragProgress("fwd", 50, 300)).toBe(0);
    expect(dragProgress("back", 450, 300)).toBe(1);
    expect(dragProgress("back", -20, 300)).toBe(0);
  });
});
