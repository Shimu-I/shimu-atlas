import { renderHook, waitFor, act } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "../lib/api";
import { clearCache, fetchCached, peek, useCached } from "../lib/cache";

describe("cache", () => {
  it("shares one request between simultaneous callers and remembers the result", async () => {
    const fn = vi.fn(async () => "x");
    const [a, b] = await Promise.all([fetchCached("k", fn), fetchCached("k", fn)]);
    expect([a, b]).toEqual(["x", "x"]);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(peek("k")).toBe("x");
  });

  it("does not store a response that was requested before a change was made", async () => {
    let release!: (v: string) => void;
    const slow = fetchCached("k", () => new Promise<string>((r) => { release = r; }));
    clearCache(); // e.g. the user saved something while the request was in flight
    release("old");
    await slow;
    expect(peek("k")).toBeUndefined();
  });

  it("useCached shows remembered data at once, then refreshes it", async () => {
    await fetchCached("n", async () => 1);
    let calls = 0;
    const { result } = renderHook(() => useCached("n", async () => { calls++; return 2; }));
    expect(result.current.data).toBe(1);        // instant, no loading state
    expect(result.current.loading).toBe(false);
    await waitFor(() => expect(result.current.data).toBe(2));
    expect(calls).toBe(1);
  });

  it("useCached reports loading, then an error when nothing is remembered", async () => {
    const { result } = renderHook(() => useCached("e", async () => { throw new Error("boom"); }));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.error).toBe("boom"));
    expect(result.current.loading).toBe(false);
  });

  it("keeps showing remembered data if the refresh fails", async () => {
    await fetchCached("d", async () => "kept");
    const { result } = renderHook(() => useCached("d", async () => { throw new Error("offline"); }));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(result.current.data).toBe("kept");
    expect(result.current.error).toBeUndefined();
  });

  it("any save, upload or delete empties the cache so changes are never hidden", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    await fetchCached("/api/books?x", async () => "list");
    await api("/api/books/1", { method: "PATCH", json: { title: "t" } });
    expect(peek("/api/books?x")).toBeUndefined();
    await fetchCached("/api/books?y", async () => "list");
    await api("/api/books");                       // a plain read leaves it alone
    expect(peek("/api/books?y")).toBe("list");
    vi.unstubAllGlobals();
  });

  it("a delete (which answers 204 with no body) also empties the cache", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
    await fetchCached("/api/books?z", async () => "list");
    await fetchCached("/api/notes/1", async () => "note");
    await api("/api/notes/1", { method: "DELETE" });
    expect(peek("/api/books?z")).toBeUndefined();
    expect(peek("/api/notes/1")).toBeUndefined();
    vi.unstubAllGlobals();
  });
});
