import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotesPage } from "../pages/Notes";
import type { Note } from "../lib/notes";

const note = (o: Partial<Note> = {}): Note => ({
  id: 1, title: "Gradient descent", body: "learning rate matters", origin: "user", book_id: 7, book_title: "Deep Learning",
  book_removed: false, page: 42, tags: ["ml"], revision: 1, created_at: "2026-12-01T10:00:00", updated_at: "2026-12-02T10:00:00",
  deleted_at: null, ...o,
});

interface Call { method: string; url: string; body?: any }
let calls: Call[];
let notes: Note[];
let patchResponses: Response[];

beforeEach(() => {
  calls = []; notes = []; patchResponses = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo, init?: RequestInit) => {
    const url = String(input); const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url, body });
    const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status });
    if (url.startsWith("/api/books")) return json({ items: [{ id: 7, title: "Deep Learning" }], total: 1, page: 1, page_size: 100 });
    if (url === "/api/tags") return json([{ name: "ml", count: 1 }, { name: "nlp", count: 1 }]);
    if (url.startsWith("/api/notes?")) return json({ items: notes, total: notes.length, page: 1, page_size: 30 });
    if (method === "POST" && url === "/api/notes") { const n = note({ id: 99, title: body.title, body: body.body, tags: body.tags, book_id: null, book_title: null, page: null }); notes = [n]; return json(n, 201); }
    if (method === "PATCH") return patchResponses.shift() ?? json(note({ id: 1, ...body, revision: body.revision + 1 }));
    const m = url.match(/^\/api\/notes\/(\d+)$/);
    if (m) return json(notes.find((n) => n.id === Number(m[1])));
    return json({});
  }));
});
afterEach(() => vi.unstubAllGlobals());

const renderAt = (path: string) => render(
  <MemoryRouter initialEntries={[path]}><Routes><Route path="/notes" element={<NotesPage />} /><Route path="/notes/:id" element={<NotesPage />} /></Routes></MemoryRouter>,
);

describe("Notes screen", () => {
  it("says so when there are no notes, and shows no made-up ones", async () => {
    renderAt("/notes");
    expect(await screen.findByText("No notes yet")).toBeInTheDocument();
  });

  it("lists real notes with book, page and tags, and filters by tag through the server", async () => {
    notes = [note()];
    renderAt("/notes");
    const list = await screen.findByRole("list", { name: "Notes" });
    expect(within(list).getByText("Gradient descent")).toBeInTheDocument();
    expect(within(list).getByText(/Deep Learning · p\. 42/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /^nlp/ }));
    await waitFor(() => expect(calls.some((c) => c.url.includes("tag=nlp"))).toBe(true));
  });

  it("marks a note whose book was deleted instead of hiding it", async () => {
    notes = [note({ book_id: null, book_removed: true })];
    renderAt("/notes");
    expect(await screen.findByText(/Deep Learning · p\. 42 \(removed\)/)).toBeInTheDocument();
  });

  it("creates a note by itself after you stop typing, and never saves an empty one", async () => {
    renderAt("/notes/new");
    const box = await screen.findByLabelText("Note text (Markdown)");
    await new Promise((r) => setTimeout(r, 1000));
    expect(calls.some((c) => c.method === "POST")).toBe(false);          // nothing typed, nothing saved
    await userEvent.type(box, "hello **world**");
    await waitFor(() => expect(calls.find((c) => c.method === "POST")?.body.body).toBe("hello **world**"), { timeout: 3000 });
    expect(await screen.findByText("Saved")).toBeInTheDocument();
    expect(screen.getByText("world").tagName).toBe("STRONG");              // live preview
  });

  it("does not render HTML typed into a note", async () => {
    renderAt("/notes/new");
    await userEvent.type(await screen.findByLabelText("Note text (Markdown)"), "x<img src=x onerror=alert(1)>", { delay: 0 });
    expect(document.querySelector("img")).toBeNull();
  });

  it("asks what to do when the note changed on another device, and keeps nothing silently", async () => {
    notes = [note()];
    const theirs = note({ body: "edited on the phone", revision: 2 });
    patchResponses = [new Response(JSON.stringify({ detail: "x", current: theirs }), { status: 409 })];
    renderAt("/notes/1");
    const box = await screen.findByLabelText("Note text (Markdown)");
    await userEvent.type(box, "!");
    const dialog = await screen.findByRole("dialog", { name: "Note changed on another device" }, { timeout: 3000 });
    await userEvent.click(within(dialog).getByRole("button", { name: "Keep my version" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(2), { timeout: 3000 });
    const retry = calls.filter((c) => c.method === "PATCH")[1].body;
    expect(retry.revision).toBe(2);                                       // retried on top of their version
    expect(retry.body).toBe("learning rate matters!");                    // with my text
  });

  it("only sends book and page when you change them, so a note from a deleted book can still be edited", async () => {
    notes = [note({ book_id: null, book_removed: true })];
    renderAt("/notes/1");
    await userEvent.type(await screen.findByLabelText("Note text (Markdown)"), "?");
    await waitFor(() => expect(calls.some((c) => c.method === "PATCH")).toBe(true), { timeout: 3000 });
    const sent = calls.find((c) => c.method === "PATCH")!.body;
    expect("book_id" in sent || "page" in sent).toBe(false);
  });
});
