import { describe, expect, it } from "vitest";
import type { Book } from "../lib/books";
import { authorLine, groupShelves, NO_CATEGORY, parseAuthors } from "../lib/shelf";
import { contentBox } from "../lib/coverImport";

const book = (id: number, title: string, category: string | null, authors: string[] = []): Book => ({
  id, title, authors, publisher: null, edition: null, publication_year: null, isbn: null, description: null,
  category, difficulty: null, physical_copy: true, rating: null, review: null, reading_status: "not_started",
  pdf: null, has_cover: false, created_at: "", updated_at: "",
});

describe("shelves", () => {
  const all = [book(1, "Zed", "ML"), book(2, "Alpha", "ML", ["Ann Lee"]), book(3, "Solo", "Python"), book(4, "Loose", null), book(5, "Mid", "ML")];

  it("groups by category, biggest first, unsorted last, titles A to Z", () => {
    const s = groupShelves(all);
    expect(s.map((x) => x.name)).toEqual(["ML", "Python", NO_CATEGORY]);
    expect(s[0].books.map((b) => b.title)).toEqual(["Alpha", "Mid", "Zed"]);
  });

  it("searches title, author and category, ignoring case", () => {
    expect(groupShelves(all, "ann lee")[0].books.map((b) => b.id)).toEqual([2]);
    expect(groupShelves(all, "python")[0].name).toBe("Python");
    expect(groupShelves(all, "nothing here")).toEqual([]);
  });

  it("formats author lines and parses typed names", () => {
    expect(authorLine([])).toBe("");
    expect(authorLine(["A"])).toBe("A");
    expect(authorLine(["A", "B"])).toBe("A & B");
    expect(authorLine(["A", "B", "C", "D"])).toBe("A & 3 more");
    expect(parseAuthors(" Ann Lee, Bo Chan ;; ,")).toEqual(["Ann Lee", "Bo Chan"]);
  });
});

describe("contentBox", () => {
  it("trims the white margin around a picture", () => {
    const w = 10, h = 8, d = new Uint8ClampedArray(w * h * 4).fill(255);
    for (let y = 2; y < 6; y++) for (let x = 3; x < 8; x++) { const i = (y * w + x) * 4; d[i] = 10; d[i + 1] = 20; d[i + 2] = 30; }
    expect(contentBox(d, w, h)).toEqual({ x: 3, y: 2, w: 5, h: 4 });
  });
  it("keeps the whole page when it is blank", () => {
    expect(contentBox(new Uint8ClampedArray(4 * 4 * 4).fill(255), 4, 4)).toEqual({ x: 0, y: 0, w: 4, h: 4 });
  });
});
