import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LibraryPage } from "../pages/Library";
import { BookDetailPage } from "../pages/BookDetail";
import { ToastProvider } from "../components/ui/Toast";
import type { Book } from "../lib/books";

const book = (o: Partial<Book> = {}): Book => ({
  id: 1, title: "Deep Learning", authors: ["Ian Goodfellow"], publisher: null, edition: null, publication_year: null,
  isbn: null, description: null, category: null, difficulty: null, physical_copy: false, rating: null, review: null,
  reading_status: "not_started", pdf: { page_count: 800, size_bytes: 5_000_000, original_filename: "dl.pdf" , sha256: "a".repeat(64), on_server: true },
  has_cover: true, created_at: "2026-01-01T00:00:00", updated_at: "2026-01-01T00:00:00", ...o,
});

type Handler = (url: URL, init?: RequestInit) => { status?: number; body?: unknown };
let calls: { url: URL; init?: RequestInit }[];

function mockFetch(handler: Handler) {
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    calls.push({ url, init });
    const { status = 200, body = {} } = handler(url, init);
    return new Response(status === 204 ? null : JSON.stringify(body), { status });
  }));
}

const page = (items: Book[], total = items.length) => ({ items, total, page: 1, page_size: 24 });

function renderAt(path: string) {
  render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/library" element={<LibraryPage />} />
          <Route path="/library/:id" element={<BookDetailPage />} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

const lastBooksQuery = () => [...calls].reverse().find((c) => c.url.pathname === "/api/books")!.url.searchParams;

beforeEach(() => { localStorage.clear(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("library list", () => {
  it("shows an honest empty state with a way to add the first book", async () => {
    mockFetch((u) => (u.pathname === "/api/categories" ? { body: [] } : { body: page([]) }));
    renderAt("/library");
    expect(await screen.findByText("Your library is empty")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /add your first book/i })).toBeInTheDocument();
  });

  it("renders books from the server with lazy-loaded covers", async () => {
    mockFetch((u) => (u.pathname === "/api/categories" ? { body: [] } : { body: page([book(), book({ id: 2, title: "Clean Code", authors: [], has_cover: false, reading_status: "reading" })]) }));
    renderAt("/library");
    expect(await screen.findByRole("heading", { name: "Deep Learning" })).toBeInTheDocument();
    expect(screen.getByText("Ian Goodfellow")).toBeInTheDocument();
    expect(screen.getByText("Author not set")).toBeInTheDocument();
    const card = screen.getByRole("heading", { name: "Clean Code" }).closest("li")!;
    expect(within(card).getByText("Currently reading")).toBeInTheDocument();   // badge on that book, not the filter option
    expect(screen.getByRole("img", { name: "Cover of Deep Learning" })).toHaveAttribute("loading", "lazy");
    expect(screen.getByText("2 books")).toBeInTheDocument();
  });

  it("searches, filters and sorts through the server", async () => {
    mockFetch((u) => (u.pathname === "/api/categories" ? { body: [{ name: "NLP", count: 1 }] } : { body: page([book()]) }));
    renderAt("/library");
    await screen.findByRole("heading", { name: "Deep Learning" });

    await userEvent.type(screen.getByRole("searchbox", { name: /search/i }), "gradient");
    await waitFor(() => expect(lastBooksQuery().get("q")).toBe("gradient"));

    await userEvent.selectOptions(screen.getByLabelText("Reading status"), "reading");
    await waitFor(() => expect(lastBooksQuery().get("status")).toBe("reading"));

    await userEvent.selectOptions(screen.getByLabelText("Category"), "NLP");
    await waitFor(() => expect(lastBooksQuery().get("category")).toBe("NLP"));

    await userEvent.selectOptions(screen.getByLabelText("Sort by"), "Highest rated");
    await waitFor(() => { expect(lastBooksQuery().get("sort")).toBe("rating"); expect(lastBooksQuery().get("order")).toBe("desc"); });
  });

  it("says so when nothing matches and lets you clear the filters", async () => {
    mockFetch((u) => (u.pathname === "/api/categories" ? { body: [] } : { body: page([]) }));
    renderAt("/library?q=zzz");
    expect(await screen.findByText("No books match")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /clear search/i }));
    await waitFor(() => expect(lastBooksQuery().get("q")).toBeNull());
  });

  it("remembers the list view", async () => {
    mockFetch((u) => (u.pathname === "/api/categories" ? { body: [] } : { body: page([book()]) }));
    renderAt("/library");
    await screen.findByRole("heading", { name: "Deep Learning" });
    await userEvent.click(screen.getByRole("button", { name: "List view" }));
    expect(localStorage.getItem("atlas-library-view")).toBe("list");
    expect(screen.getByRole("button", { name: "List view" })).toHaveAttribute("aria-pressed", "true");
  });

  it("shows a retryable error when the server fails", async () => {
    let fail = true;
    mockFetch((u) => {
      if (u.pathname === "/api/categories") return { body: [] };
      return fail ? { status: 500, body: { detail: "Database unavailable" } } : { body: page([book()]) };
    });
    renderAt("/library");
    expect(await screen.findByRole("alert")).toHaveTextContent("Database unavailable");
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Deep Learning" })).toBeInTheDocument();
  });

  it("paginates", async () => {
    mockFetch((u) => (u.pathname === "/api/categories" ? { body: [] } : { body: page([book()], 60) }));
    renderAt("/library");
    expect(await screen.findByText("Page 1 of 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(lastBooksQuery().get("page")).toBe("2"));
  });
});

describe("adding books", () => {
  const file = (name: string) => new File(["%PDF-1.7 fake"], name, { type: "application/pdf" });

  it("uploads a PDF, reports success and refreshes the list", async () => {
    mockFetch((u) => {
      if (u.pathname === "/api/categories") return { body: [] };
      if (u.pathname === "/api/books/upload") return { status: 201, body: book({ id: 7, title: "Clean Code" }) };
      return { body: page([]) };
    });
    renderAt("/library");
    await userEvent.click(await screen.findByRole("button", { name: /add your first book/i }));
    const dialog = await screen.findByRole("dialog", { hidden: true });
    await userEvent.upload(dialog.querySelector("#pdf-input") as HTMLInputElement, file("clean.pdf"));
    expect(await within(dialog).findByText("Added as “Clean Code”")).toBeInTheDocument();
    const upload = calls.find((c) => c.url.pathname === "/api/books/upload")!;
    expect(upload.init?.method).toBe("POST");
    expect(upload.init?.body).toBeInstanceOf(FormData);
    const listCalls = calls.filter((c) => c.url.pathname === "/api/books").length;
    expect(listCalls).toBeGreaterThanOrEqual(2); // initial load + refresh after adding
  });

  it("explains duplicates and links to the existing book", async () => {
    mockFetch((u) => {
      if (u.pathname === "/api/categories") return { body: [] };
      if (u.pathname === "/api/books/upload") return { status: 409, body: { detail: "This PDF is already in your library as “Deep Learning”.", book_id: 1 } };
      return { body: page([]) };
    });
    renderAt("/library");
    await userEvent.click(await screen.findByRole("button", { name: /add your first book/i }));
    const dialog = await screen.findByRole("dialog", { hidden: true });
    await userEvent.upload(dialog.querySelector("#pdf-input") as HTMLInputElement, file("copy.pdf"));
    expect(await within(dialog).findByText(/already in your library/)).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Open" })).toHaveAttribute("href", "/library/1");
  });

  it("shows the server's reason when a file is rejected", async () => {
    mockFetch((u) => {
      if (u.pathname === "/api/categories") return { body: [] };
      if (u.pathname === "/api/books/upload") return { status: 422, body: { detail: "Password-protected PDFs are not supported." } };
      return { body: page([]) };
    });
    renderAt("/library");
    await userEvent.click(await screen.findByRole("button", { name: /add your first book/i }));
    const dialog = await screen.findByRole("dialog", { hidden: true });
    await userEvent.upload(dialog.querySelector("#pdf-input") as HTMLInputElement, file("locked.pdf"));
    expect(await within(dialog).findByText("Password-protected PDFs are not supported.")).toBeInTheDocument();
  });
});

describe("book details", () => {
  const detail = (extra?: Handler) => mockFetch((u, init) => {
    if (u.pathname === "/api/categories") return { body: [{ name: "AI", count: 1 }] };
    if (extra) { const r = extra(u, init); if (r) return r; }
    if (u.pathname === "/api/books/1") return { body: book() };
    return { status: 404, body: { detail: "Book not found" } };
  });

  it("loads the book and keeps Save disabled until something changes", async () => {
    detail();
    renderAt("/library/1");
    expect(await screen.findByDisplayValue("Deep Learning")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
    expect(screen.getByText("All changes saved")).toBeInTheDocument();
    expect(screen.getByText("800")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /open pdf/i })).toHaveAttribute("href", "/api/books/1/file");
  });

  it("saves edits with a PATCH and confirms", async () => {
    detail((_u, init) => (init?.method === "PATCH" ? { body: book({ title: "Deep Learning, 2nd ed.", reading_status: "reading", rating: 5 }) } : undefined as never));
    renderAt("/library/1");
    const title = await screen.findByLabelText("Title");
    await userEvent.clear(title);
    await userEvent.type(title, "Deep Learning, 2nd ed.");
    await userEvent.selectOptions(screen.getByLabelText("Reading status"), "Currently reading");
    await userEvent.selectOptions(screen.getByLabelText("Your rating"), "5 of 5");
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Changes saved")).toBeInTheDocument();
    const patch = calls.find((c) => c.init?.method === "PATCH")!;
    const sent = JSON.parse(String(patch.init!.body));
    expect(sent).toMatchObject({ title: "Deep Learning, 2nd ed.", reading_status: "reading", rating: 5, authors: ["Ian Goodfellow"] });
    expect(screen.getByText("All changes saved")).toBeInTheDocument();
  });

  it("shows the server's validation message instead of failing silently", async () => {
    detail((_u, init) => (init?.method === "PATCH" ? { status: 422, body: { detail: [{ loc: ["body", "isbn"], msg: "ISBN must have 10 or 13 digits" }] } } : undefined as never));
    renderAt("/library/1");
    await userEvent.type(await screen.findByLabelText("ISBN"), "123");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("isbn: ISBN must have 10 or 13 digits");
  });

  it("asks for confirmation before deleting, and only then deletes", async () => {
    detail((_u, init) => (init?.method === "DELETE" ? { status: 204 } : undefined as never));
    renderAt("/library/1");
    await userEvent.click(await screen.findByRole("button", { name: /delete book/i }));
    expect(calls.some((c) => c.init?.method === "DELETE")).toBe(false);
    const dialog = await screen.findByRole("dialog", { hidden: true });
    expect(within(dialog).getByText(/cannot be undone/i)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete permanently" }));
    await waitFor(() => expect(calls.some((c) => c.init?.method === "DELETE" && c.url.pathname === "/api/books/1")).toBe(true));
  });

  it("says so when the book does not exist", async () => {
    detail();
    renderAt("/library/99");
    expect(await screen.findByText("Book not found")).toBeInTheDocument();
  });
});
