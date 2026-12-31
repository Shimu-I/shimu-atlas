import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { openHref, type Book } from "../lib/books";
import { BookCard, BookRow } from "../features/library/BookCard";

const base: Omit<Book, "pdf"> = {
  id: 7, title: "Fluent Python", authors: ["Luciano Ramalho"], publisher: null, edition: null, publication_year: null, isbn: null,
  description: null, category: null, difficulty: null, physical_copy: false, rating: null, review: null, reading_status: "not_started",
  has_cover: false, created_at: "", updated_at: "",
};
const digital: Book = { ...base, pdf: { page_count: 10, size_bytes: 1, original_filename: "f.pdf", sha256: "a", on_server: false } };
const paper: Book = { ...base, physical_copy: true, pdf: null };

describe("one click to read", () => {
  it("opens the reader for a book with a PDF and the details for a paper book", () => {
    expect(openHref(digital)).toBe("/read/7");
    expect(openHref(paper)).toBe("/library/7");
  });

  it.each([["card", BookCard], ["row", BookRow]] as const)("a %s opens the reader and keeps a separate details link", (_n, Comp) => {
    render(<MemoryRouter><ul><Comp book={digital} /></ul></MemoryRouter>);
    const links = screen.getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["/read/7", "/library/7"]);
    expect(screen.getByLabelText("Details for Fluent Python")).toBeTruthy();
  });
});
