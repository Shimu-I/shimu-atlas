import { afterEach, describe, expect, it, vi } from "vitest";
import { getProgress, saveProgress } from "../lib/progress";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
afterEach(() => vi.unstubAllGlobals());

describe("reading progress client", () => {
  it("returns null when nothing is saved yet", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(200, null)));
    expect(await getProgress(1)).toBeNull();
  });

  it("sends the page with the last seen revision", async () => {
    const f = vi.fn(async () => json(200, { page: 4, revision: 3, page_count: 10, updated_at: "x" }));
    vi.stubGlobal("fetch", f);
    const r = await saveProgress(7, 4, 2);
    expect(r).toEqual({ ok: true, progress: { page: 4, revision: 3, page_count: 10, updated_at: "x" } });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/books/7/progress");
    expect(JSON.parse(init.body as string)).toEqual({ page: 4, revision: 2 });
  });

  it("treats a 409 as a conflict carrying the other device's page, not as an error", async () => {
    const current = { page: 9, revision: 5, page_count: 10, updated_at: "y" };
    vi.stubGlobal("fetch", vi.fn(async () => json(409, { detail: "Your progress was updated on another device.", current })));
    expect(await saveProgress(7, 2, 1)).toEqual({ ok: false, conflict: current });
  });

  it("still throws on real errors", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(422, { detail: "Page must be between 1 and 3." })));
    await expect(saveProgress(7, 9, 0)).rejects.toThrow("Page must be between 1 and 3.");
  });
});
