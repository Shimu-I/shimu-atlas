import { describe, expect, it } from "vitest";
import { PAPERS } from "../lib/readerPrefs";

describe("paper themes", () => {
  it("never multiplies an inverted page onto a dark sheet (it would turn the light text dark again)", () => {
    for (const p of Object.values(PAPERS)) {
      if (p.filter?.includes("invert")) expect(p.blend).toBe(false);
    }
  });
  it("only light sheets blend, so ink stays dark on them", () => {
    expect(PAPERS.classic.blend).toBe(true);
    expect(PAPERS.vintage.blend).toBe(true);
  });
});
