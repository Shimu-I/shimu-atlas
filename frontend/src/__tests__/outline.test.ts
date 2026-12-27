import { beforeEach, describe, expect, it } from "vitest";
import { currentEntry, flattenOutline, loadStoredOutline, outlineKey, storeOutline, type OutlineItem } from "../lib/outline";

const toc: OutlineItem[] = [
  { title: "Part One", page: 1, items: [
    { title: "Chapter 1", page: 2, items: [] },
    { title: "Chapter 2", page: 4, items: [{ title: "Section 2.1", page: 5, items: [] }] },
  ] },
  { title: "Part Two", page: 7, items: [] },
  { title: "Dead link", page: null, items: [] },
];

describe("outline", () => {
  beforeEach(() => localStorage.clear());

  it("flattens in reading order", () => {
    expect(flattenOutline(toc).map((i) => i.title)).toEqual(["Part One", "Chapter 1", "Chapter 2", "Section 2.1", "Part Two", "Dead link"]);
  });

  it("finds the deepest entry at or before the page", () => {
    expect(currentEntry(toc, 1)?.title).toBe("Part One");
    expect(currentEntry(toc, 3)?.title).toBe("Chapter 1");
    expect(currentEntry(toc, 5)?.title).toBe("Section 2.1");
    expect(currentEntry(toc, 12)?.title).toBe("Part Two");
  });

  it("ignores entries without a page and handles empty contents", () => {
    expect(currentEntry([{ title: "x", page: null, items: [] }], 3)).toBeNull();
    expect(currentEntry([], 3)).toBeNull();
  });

  it("stores and reloads per book", () => {
    const key = outlineKey("abc");
    expect(loadStoredOutline(key)).toBeNull();
    storeOutline(key, toc);
    expect(loadStoredOutline(key)).toEqual(toc);
    expect(loadStoredOutline(outlineKey("other"))).toBeNull();
  });

  it("remembers a book with no contents as empty, not unknown", () => {
    storeOutline(outlineKey("none"), []);
    expect(loadStoredOutline(outlineKey("none"))).toEqual([]);
  });
});
