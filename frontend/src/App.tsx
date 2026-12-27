import { useCallback, useEffect, useState } from "react";
import { WifiOff } from "lucide-react";
import { Route, Routes } from "react-router-dom";
import { api, ApiError } from "./lib/api";
import { NAV } from "./lib/nav";
import { AppShell } from "./components/layout/AppShell";
import { Button } from "./components/ui/Button";
import { AuthPage } from "./pages/AuthPage";
import { Dashboard } from "./pages/Dashboard";
import { BookDetailPage, LibraryPage, NotesPage, ReaderPage, SettingsPage, ShelfPage } from "./lib/lazyPages";
import { clearCache } from "./lib/cache";
import { Suspense } from "react";
import { Skeleton } from "./components/ui/Skeleton";
import { Stub } from "./pages/Stub";

type Auth = { state: "loading" } | { state: "setup"; needsKey: boolean } | { state: "login"; needsKey?: boolean } | { state: "in"; username: string; authRequired: boolean } | { state: "offline" };

export default function App() {
  const [auth, setAuth] = useState<Auth>({ state: "loading" });

  const refresh = useCallback(async () => {
    try {
      const me = await api<{ username: string; auth_required?: boolean }>("/api/auth/me");
      setAuth({ state: "in", username: me.username, authRequired: me.auth_required !== false });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        const s = await api<{ setup_required: boolean; setup_key_required?: boolean }>("/api/auth/status").catch(() => null);
        setAuth(s ? (s.setup_required ? { state: "setup", needsKey: !!s.setup_key_required } : { state: "login" }) : { state: "offline" });
      } else setAuth({ state: "offline" });
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const signOut = useCallback(async () => {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    clearCache();
    setAuth({ state: "login" });
  }, []);

  if (auth.state === "loading") return <div role="status" className="p-8 text-muted">Loading…</div>;
  if (auth.state === "offline")
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6">
        <WifiOff aria-hidden className="mb-4 text-accent-text" size={28} />
        <h1 className="font-display text-3xl font-semibold text-heading">Cannot reach your Atlas server</h1>
        <p className="mt-3 text-muted">
          Your library lives on your own computer. Check that it is switched on and awake, and that Tailscale is
          connected on this device{typeof navigator !== "undefined" && navigator.onLine === false ? " (this device is offline right now)" : ""}.
        </p>
        <p className="mt-2 text-sm text-muted">On the computer, the server starts with <code>scripts/start.sh</code>.</p>
        <Button variant="primary" className="mt-6 self-start" onClick={() => { setAuth({ state: "loading" }); void refresh(); }}>Try again</Button>
      </main>
    );
  if (auth.state === "setup" || auth.state === "login") return <AuthPage setup={auth.state === "setup"} needsKey={auth.state === "setup" && auth.needsKey} onDone={refresh} />;

  return (
    <Routes>
      <Route path="read/:id" element={<Suspense fallback={<div role="status" aria-label="Loading" className="p-6"><Skeleton className="h-10 w-full" /></div>}><ReaderPage /></Suspense>} />
      <Route element={<AppShell username={auth.authRequired ? auth.username : undefined} onSignOut={auth.authRequired ? signOut : undefined} />}>
        <Route index element={<Dashboard />} />
        <Route path="library" element={<LibraryPage />} />
        <Route path="shelf" element={<ShelfPage />} />
        <Route path="library/:id" element={<BookDetailPage />} />
        <Route path="notes" element={<NotesPage />} />
        <Route path="notes/:id" element={<NotesPage />} />
        <Route path="settings" element={<SettingsPage onSignOut={auth.authRequired ? signOut : undefined} />} />
        {NAV.filter((n) => !["/", "/library", "/settings", "/notes"].includes(n.to)).map((n) => (
          <Route key={n.to} path={n.to.slice(1)} element={<Stub />} />
        ))}
        <Route path="*" element={<Stub />} />
      </Route>
    </Routes>
  );
}
