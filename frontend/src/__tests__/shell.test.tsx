import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "../components/layout/AppShell";
import { Dashboard } from "../pages/Dashboard";
import { Stub } from "../pages/Stub";
import { ThemeProvider } from "../lib/theme";
import { NAV } from "../lib/nav";

function renderApp(path = "/", onSignOut = vi.fn()) {
  const utils = render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<AppShell username="shimu" onSignOut={onSignOut} />}>
            <Route index element={<Dashboard />} />
            {NAV.filter((n) => n.to !== "/").map((n) => <Route key={n.to} path={n.to.slice(1)} element={<Stub />} />)}
          </Route>
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  );
  return Object.assign(utils, { onSignOut });
}

beforeEach(() => { document.documentElement.dataset.theme = "light"; });

describe("navigation", () => {
  it("exposes every section from the spec, including Analytics", () => {
    renderApp();
    const nav = screen.getAllByRole("navigation", { name: "Main" })[0];
    for (const label of ["Home", "My Library", "Reading", "My Notes", "Knowledge Explorer", "AI Assistant",
      "Career Intelligence", "Learning Recommendations", "Projects", "Analytics", "Settings"]) {
      expect(within(nav).getByRole("link", { name: new RegExp(`^${label}`) })).toBeInTheDocument();
    }
  });

  it("navigates and marks the current page", async () => {
    renderApp();
    const nav = screen.getAllByRole("navigation", { name: "Main" })[0];
    await userEvent.click(within(nav).getByRole("link", { name: /^Analytics/ }));
    expect(screen.getByRole("heading", { level: 1, name: "Analytics" })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: /^Analytics/ })).toHaveAttribute("aria-current", "page");
  });

  it("has a skip link and a breadcrumb on inner pages", () => {
    renderApp("/analytics");
    expect(screen.getByText("Skip to content")).toHaveAttribute("href", "#main");
    expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toBeInTheDocument();
  });
});

describe("command palette", () => {
  it("opens with Ctrl+K, filters and navigates with the keyboard", async () => {
    renderApp();
    await userEvent.keyboard("{Control>}k{/Control}");
    const box = screen.getByRole("combobox");
    expect(box).toHaveFocus();
    await userEvent.type(box, "analy");
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("heading", { level: 1, name: "Analytics" })).toBeInTheDocument();
  });

  it("shows a message when nothing matches", async () => {
    renderApp();
    await userEvent.keyboard("{Control>}k{/Control}");
    await userEvent.type(screen.getByRole("combobox"), "zzzz");
    expect(screen.getByText("No matching commands.")).toBeInTheDocument();
  });

  it("can sign out", async () => {
    const { onSignOut } = renderApp();
    await userEvent.keyboard("{Control>}k{/Control}");
    await userEvent.type(screen.getByRole("combobox"), "sign out");
    await userEvent.keyboard("{Enter}");
    expect(onSignOut).toHaveBeenCalled();
  });
});

describe("theme", () => {
  it("toggles and persists the theme", async () => {
    renderApp();
    await userEvent.click(screen.getByRole("button", { name: "Switch to dark theme" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem("atlas-theme")).toBe("dark");
  });
});

describe("honest empty states", () => {
  it("home shows zeros and an add prompt for an empty library, no invented numbers", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      continue_reading: null, today_seconds: 0, streak_days: 0, in_progress: 0, total_books: 0, tracking: false, recent: [],
    }), { status: 200 })));
    renderApp();
    expect(await screen.findByText(/Your library is empty/)).toBeInTheDocument();
    expect(screen.getByText("0 min")).toBeInTheDocument();
    expect(screen.getByText("0 days")).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it("home shows the real book, page and percent being read", async () => {
    const book = { id: 7, title: "Real Book", authors: ["A. Author"], has_cover: false };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      continue_reading: { book, page: 25, page_count: 100 }, today_seconds: 2700, streak_days: 1, in_progress: 1,
      total_books: 1, tracking: true, recent: [book],
    }), { status: 200 })));
    renderApp();
    expect(await screen.findByText("Page 25 of 100")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "25");
    expect(screen.getByText("45 min")).toBeInTheDocument();
    expect(screen.getByText("1 day")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Real Book/ }).length).toBeGreaterThan(1);
    vi.unstubAllGlobals();
  });

  it("analytics page says nothing is back-filled", () => {
    renderApp("/analytics");
    expect(screen.getByText(/nothing is back-filled or invented/i)).toBeInTheDocument();
  });
});

describe("statDuration", () => {
  it("never shows 0 min when some reading happened", async () => {
    const { statDuration } = await import("../lib/dashboard");
    expect([0, 13, 60, 2700, 8100].map(statDuration)).toEqual(["0 min", "<1 min", "1 min", "45 min", "2 h 15 min"]);
  });
});

describe("sidebar states", () => {
  beforeEach(() => localStorage.clear());

  it("collapses to icons, hides, and comes back from the top bar", async () => {
    renderApp();
    expect(screen.getByRole("complementary", { name: "Sidebar" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Collapse sidebar to icons" }));
    expect(localStorage.getItem("atlas-sidebar")).toBe("rail");
    await userEvent.click(screen.getByRole("button", { name: "Hide sidebar" }));
    expect(screen.queryByRole("complementary", { name: "Sidebar" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show sidebar" }));
    expect(screen.getByRole("complementary", { name: "Sidebar" })).toBeInTheDocument();
    expect(localStorage.getItem("atlas-sidebar")).toBe("open");
  });

  it("remembers a hidden sidebar after a reload", () => {
    localStorage.setItem("atlas-sidebar", "hidden");
    renderApp();
    expect(screen.queryByRole("complementary", { name: "Sidebar" })).not.toBeInTheDocument();
  });
});
