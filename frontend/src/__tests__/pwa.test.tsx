import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsPage } from "../pages/Settings";
import { ThemeProvider } from "../lib/theme";
import { _resetInstallForTests, listenForInstall } from "../lib/install";

const pub = (f: string) => resolve(__dirname, "../../public", f);
const ORIGIN = "https://atlas.test";

// ---------------------------------------------------------------- service worker (real code, in a sandbox)

function loadSw() {
  const handlers: Record<string, (e: unknown) => void> = {};
  const store = new Map<string, Map<string, unknown>>();
  const key = (r: unknown) => new URL(typeof r === "string" ? r : (r as { url: string }).url, ORIGIN).pathname;
  const caches = {
    open: async (n: string) => {
      if (!store.has(n)) store.set(n, new Map());
      const m = store.get(n)!;
      return {
        addAll: async (urls: string[]) => urls.forEach((u) => m.set(key(u), { from: `shell:${u}` })),
        put: async (k: unknown, v: unknown) => { m.set(key(k), v); },
      };
    },
    match: async (k: unknown) => { for (const m of store.values()) if (m.has(key(k))) return m.get(key(k)); return undefined; },
    keys: async () => [...store.keys()],
    delete: async (n: string) => store.delete(n),
  };
  const net = { fn: async (_r: unknown): Promise<unknown> => ({ ok: true, from: "network", clone() { return this; } }), calls: 0 };
  const self = { addEventListener: (t: string, h: (e: unknown) => void) => { handlers[t] = h; }, location: { origin: ORIGIN },
    skipWaiting: vi.fn(async () => {}), clients: { claim: vi.fn(async () => {}) } };
  vm.runInNewContext(readFileSync(pub("sw.js"), "utf8"), { self, caches, URL, Promise,
    fetch: (r: unknown) => { net.calls++; return net.fn(r); } });

  const lifecycle = async (type: "install" | "activate") => {
    const waits: Promise<unknown>[] = [];
    handlers[type]({ waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  };
  const fetchEvent = (path: string, o: { method?: string; mode?: string; origin?: string } = {}) => {
    let responded: Promise<unknown> | undefined;
    const request = { method: o.method ?? "GET", mode: o.mode ?? "no-cors", url: `${o.origin ?? ORIGIN}${path}` };
    handlers.fetch({ request, respondWith: (p: Promise<unknown>) => { responded = p; } });
    return { intercepted: responded !== undefined, result: async () => responded };
  };
  return { store, net, self, lifecycle, fetchEvent };
}

describe("service worker", () => {
  it("never intercepts or caches anything under /api/", async () => {
    const sw = loadSw();
    await sw.lifecycle("install");
    for (const p of ["/api/books", "/api/books/3/file", "/api/books/3/cover", "/api/auth/me", "/api/books?q=a"]) {
      expect(sw.fetchEvent(p).intercepted, p).toBe(false);
      expect(sw.fetchEvent(p, { mode: "navigate" }).intercepted, `${p} (navigation)`).toBe(false);
    }
    for (const m of store(sw)) expect([...m.keys()].some((k) => k.startsWith("/api/"))).toBe(false);
  });

  it("ignores writes and other websites", () => {
    const sw = loadSw();
    expect(sw.fetchEvent("/library", { method: "POST" }).intercepted).toBe(false);
    expect(sw.fetchEvent("/assets/x.js", { origin: "https://evil.test" }).intercepted).toBe(false);
  });

  it("opens the cached app shell when the network is down", async () => {
    const sw = loadSw();
    await sw.lifecycle("install");
    sw.net.fn = async () => { throw new TypeError("offline"); };
    const ev = sw.fetchEvent("/library/3", { mode: "navigate" });
    expect(ev.intercepted).toBe(true);
    expect(await ev.result()).toEqual({ from: "shell:/" });
  });

  it("prefers the network for pages so updates arrive", async () => {
    const sw = loadSw();
    await sw.lifecycle("install");
    expect(await sw.fetchEvent("/", { mode: "navigate" }).result()).toMatchObject({ from: "network" });
  });

  it("serves hashed assets from cache after the first load", async () => {
    const sw = loadSw();
    await sw.lifecycle("install");
    await sw.fetchEvent("/assets/app-1a2b3c.js").result();
    expect(sw.net.calls).toBe(1);
    await new Promise((r) => setTimeout(r, 0));
    const again = await sw.fetchEvent("/assets/app-1a2b3c.js").result();
    expect(sw.net.calls).toBe(1);               // second read did not touch the network
    expect(again).toMatchObject({ from: "network" });
  });

  it("removes old caches on update and takes control", async () => {
    const sw = loadSw();
    sw.store.set("atlas-shell-v0", new Map());
    await sw.lifecycle("install");
    await sw.lifecycle("activate");
    expect([...sw.store.keys()]).toEqual(["atlas-shell-v1"]);
    expect(sw.self.clients.claim).toHaveBeenCalled();
  });
});
const store = (sw: ReturnType<typeof loadSw>) => [...sw.store.values()] as Map<string, unknown>[];

// ---------------------------------------------------------------- manifest, icons, html

function pngSize(file: string): [number, number] {
  const b = readFileSync(pub(file));
  expect(b.subarray(1, 4).toString()).toBe("PNG");
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

describe("installability files", () => {
  const manifest = JSON.parse(readFileSync(pub("manifest.webmanifest"), "utf8"));

  it("has what browsers require to offer installation", () => {
    expect(manifest).toMatchObject({ name: "Shimu Atlas", start_url: "/", scope: "/", display: "standalone" });
    expect(manifest.short_name.length).toBeLessThanOrEqual(12);
    const purposes = manifest.icons.map((i: { sizes: string; purpose: string }) => `${i.sizes}:${i.purpose}`);
    expect(purposes).toEqual(expect.arrayContaining(["192x192:any", "512x512:any", "512x512:maskable"]));
  });

  it("every listed icon exists and is really the size it claims", () => {
    for (const i of manifest.icons as { src: string; sizes: string }[]) {
      const [w, h] = i.sizes.split("x").map(Number);
      expect(pngSize(i.src.replace(/^\//, ""))).toEqual([w, h]);
    }
    expect(pngSize("apple-touch-icon.png")).toEqual([180, 180]);
  });

  it("index.html links the manifest and icons, sets mobile meta, and has no inline script (strict CSP)", () => {
    const html = readFileSync(resolve(__dirname, "../../index.html"), "utf8");
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(html).toContain('rel="apple-touch-icon"');
    expect(html).toContain("viewport-fit=cover");
    expect(html).toMatch(/name="theme-color"/);
    const inline = html.match(/<script(?![^>]*\ssrc=)[^>]*>/g);
    expect(inline).toBeNull();
  });
});

// ---------------------------------------------------------------- settings install panel

function renderSettings() {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ status: "ok", version: "0.1.0", database: "ok", ai: "not_configured" }))));
  render(<ThemeProvider><MemoryRouter><SettingsPage onSignOut={() => {}} /></MemoryRouter></ThemeProvider>);
}
const stubMedia = (standalone: boolean) =>
  Object.defineProperty(window, "matchMedia", { configurable: true, value: vi.fn(() => ({ matches: standalone, addEventListener() {}, removeEventListener() {} })) });
const stubSecure = (v: boolean) => Object.defineProperty(window, "isSecureContext", { configurable: true, value: v });

describe("Settings: use on your phone", () => {
  beforeEach(() => { _resetInstallForTests(); stubMedia(false); stubSecure(true); listenForInstall(); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("shows how to install by hand when the browser has not offered a prompt", async () => {
    renderSettings();
    expect(await screen.findByText(/Secure \(HTTPS\)/)).toBeInTheDocument();
    expect(screen.getByText(/running in the browser/)).toBeInTheDocument();
    expect(screen.getByText(/Add to Home Screen/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /install shimu atlas/i })).not.toBeInTheDocument();
  });

  it("warns plainly when the connection is not secure", async () => {
    stubSecure(false);
    renderSettings();
    expect(await screen.findByText(/Not secure/)).toBeInTheDocument();
  });

  it("offers a working Install button once the browser fires the install event", async () => {
    renderSettings();
    const prompt = vi.fn(async () => {});
    const ev = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt, userChoice: Promise.resolve({ outcome: "accepted" }) });
    await act(async () => { window.dispatchEvent(ev); });
    expect(ev.defaultPrevented).toBe(true);
    await userEvent.click(await screen.findByRole("button", { name: /install shimu atlas/i }));
    expect(prompt).toHaveBeenCalledTimes(1);
  });

  it("recognises the installed app", async () => {
    stubMedia(true);
    listenForInstall();
    renderSettings();
    expect(await screen.findByText(/using the installed app/)).toBeInTheDocument();
    expect(screen.queryByText(/Add to Home Screen/)).not.toBeInTheDocument();
  });
});
