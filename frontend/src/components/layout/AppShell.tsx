import { Suspense, useCallback, useEffect, useState } from "react";
import { Outlet } from "react-router-dom";
import art from "../../assets/aurora-book.webp";
import { Sidebar, type SidebarMode } from "./Sidebar";
import { TopBar } from "./TopBar";
import { BottomNav, Drawer } from "./MobileNav";
import { CommandPalette } from "./CommandPalette";
import { PageSkeleton } from "../ui/Skeleton";

function loadMode(): SidebarMode {
  try {
    const v = localStorage.getItem("atlas-sidebar");
    if (v === "rail" || v === "hidden" || v === "open") return v;
    if (v === "collapsed") return "rail";
  } catch { /* ignore */ }
  return "open";
}

export function AppShell({ username, onSignOut }: { username?: string; onSignOut?: () => void }) {
  const [mode, setModeState] = useState<SidebarMode>(loadMode);
  const [drawer, setDrawer] = useState(false);
  const [palette, setPalette] = useState(false);

  const setMode = (m: SidebarMode) => {
    setModeState(m);
    try { localStorage.setItem("atlas-sidebar", m); } catch { /* ignore */ }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((p) => !p); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const closeDrawer = useCallback(() => setDrawer(false), []);
  const closePalette = useCallback(() => setPalette(false), []);

  return (
    <div className="flex min-h-dvh">
      <div aria-hidden className="app-bg" style={{ "--art": `url(${art})` } as React.CSSProperties} />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-control focus:bg-surface focus:px-3 focus:py-2">Skip to content</a>
      <Sidebar mode={mode} onMode={setMode} />
      <div className="min-w-0 flex-1">
        <TopBar username={username} onSearch={() => setPalette(true)} sidebarHidden={mode === "hidden"} onShowSidebar={() => setMode("open")} />
        <main id="main" className="mx-auto w-full max-w-6xl px-4 pb-28 pt-4 md:px-8 md:pb-12">
          <Suspense fallback={<PageSkeleton />}><Outlet /></Suspense>
        </main>
      </div>
      <BottomNav onMore={() => setDrawer(true)} />
      <Drawer open={drawer} onClose={closeDrawer} />
      <CommandPalette open={palette} onClose={closePalette} onSignOut={onSignOut} />
    </div>
  );
}
