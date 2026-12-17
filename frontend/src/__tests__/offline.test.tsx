import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { ThemeProvider } from "../lib/theme";
import { ToastProvider } from "../components/ui/Toast";

afterEach(() => vi.unstubAllGlobals());

const renderApp = () => render(<ThemeProvider><ToastProvider><MemoryRouter><App /></MemoryRouter></ToastProvider></ThemeProvider>);

describe("when the server cannot be reached (laptop asleep, Tailscale off)", () => {
  it("explains it in plain words, with no developer commands, and offers a retry", async () => {
    const fetchMock = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    vi.stubGlobal("fetch", fetchMock);
    renderApp();
    expect(await screen.findByRole("heading", { name: "Cannot reach your Atlas server" })).toBeInTheDocument();
    expect(screen.getByText(/switched on and awake/)).toBeInTheDocument();
    expect(screen.getByText(/Tailscale/)).toBeInTheDocument();
    expect(screen.queryByText(/uvicorn/)).not.toBeInTheDocument();

    const before = fetchMock.mock.calls.length;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("heading", { name: "Cannot reach your Atlas server" });
    expect(fetchMock.mock.calls.length).toBeGreaterThan(before);   // it really retried
  });

  it("recovers on retry once the server is back", async () => {
    let up = false;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (!up) throw new TypeError("Failed to fetch");
      const path = String(input);
      if (path.includes("/api/auth/me")) return new Response(JSON.stringify({ id: 1, username: "shimu" }), { status: 200 });
      if (path.includes("/api/dashboard")) return new Response(JSON.stringify({ continue_reading: null, today_seconds: 0, streak_days: 0, in_progress: 0, total_books: 0, tracking: false, recent: [] }), { status: 200 });
      return new Response(JSON.stringify({}), { status: 200 });
    }));
    renderApp();
    await screen.findByRole("button", { name: "Try again" });
    up = true;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Keep exploring knowledge" })).toBeInTheDocument();
  });
});

describe("login switched off", () => {
  it("opens straight to Home with no sign-in screen or sign-out controls", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes("/api/auth/me"))
        return new Response(JSON.stringify({ id: 1, username: "owner", auth_required: false }), { status: 200 });
      if (String(input).includes("/api/dashboard")) return new Response(JSON.stringify({ continue_reading: null, today_seconds: 0, streak_days: 0, in_progress: 0, total_books: 0, tracking: false, recent: [] }), { status: 200 });
      return new Response(JSON.stringify({}), { status: 200 });
    }));
    renderApp();
    expect(await screen.findByRole("heading", { level: 1, name: "Keep exploring knowledge" })).toBeInTheDocument();
    expect(screen.queryByText("owner")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument();
  });
});
