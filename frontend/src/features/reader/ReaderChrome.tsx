import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import {
  BookOpen, Bookmark as BookmarkIcon, BookmarkCheck, ChevronDown, ChevronLeft, ChevronRight, Home, Library,
  List, ListTree, Maximize, Minimize, Moon, NotebookPen, ScrollText, Settings, Sun, ZoomIn, ZoomOut,
} from "lucide-react";
import { BrandIcon } from "../../lib/nav";
import "./readerScene.css";

const railItems = [
  { to: "/", label: "Home", icon: Home, end: true },
  { to: "/library", label: "Library", icon: Library, end: false },
  { to: "/notes", label: "My Notes", icon: NotebookPen, end: false },
  { to: "/settings", label: "Settings", icon: Settings, end: false },
];

/** Slim navigation on the left, so the reader still feels part of the app. */
export function LeftRail({ compact = false }: { compact?: boolean }) {
  return (
    <nav aria-label="Atlas" className={`scene-card hidden shrink-0 flex-col rounded-[1.75rem] py-5 lg:flex ${compact ? "w-[4.25rem] px-2" : "w-[9.25rem] px-3"}`}>
      <Link to="/" className="mb-8 flex flex-col items-center gap-2 text-center" aria-label="Shimu Atlas home">
        <BrandIcon aria-hidden size={34} className="text-[#b9a2ff]" />
        {!compact && <span className="font-display text-base font-semibold leading-tight">Shimu Atlas</span>}
      </Link>
      <ul className="flex flex-col gap-1.5">
        {railItems.map(({ to, label, icon: Icon, end }) => (
          <li key={to}>
            <NavLink to={to} end={end} title={label} aria-label={label}
              className={({ isActive }) => `flex min-h-11 items-center rounded-xl text-sm font-medium transition-colors ${compact ? "justify-center" : "gap-3 px-3"} ${
                isActive || (to === "/library" && location.pathname.startsWith("/read")) ? "bg-[#6d3df0] text-white shadow-[0_6px_18px_-6px_#6d3df0]" : "text-[#e7ddf5] hover:bg-white/10"}`}>
              <Icon aria-hidden size={18} />{!compact && label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function TopBar({
  libraryHref, ready, view, onView, paperIsDark, onToggleTheme, fullscreen, onFullscreen, onSettings,
  marked, onBookmark, noteHref, bookmarkCount, onBookmarks, zoom, contentsOpen, onContents,
}: {
  libraryHref: string; ready: boolean; view: "book" | "classic"; onView: () => void;
  paperIsDark: boolean; onToggleTheme: () => void; fullscreen: boolean; onFullscreen: () => void; onSettings: () => void;
  marked: boolean; onBookmark: () => void; noteHref: string; bookmarkCount: number; onBookmarks: () => void;
  zoom?: { out: () => void; in: () => void }; contentsOpen: boolean; onContents: () => void;
}) {
  return (
    <header className="flex items-center gap-2">
      <Link to={libraryHref} className="scene-card scene-btn gap-2 px-4 text-sm font-medium" aria-label="Back to the book">
        <ChevronLeft aria-hidden size={18} /><span className="hidden sm:inline">Back to Library</span><span className="sm:hidden">Back</span>
      </Link>
      <div className="flex-1" />
      <div className="scene-card flex items-center rounded-full px-1">
        <button className="scene-btn" aria-pressed={contentsOpen} aria-label={contentsOpen ? "Hide contents" : "Show contents"} onClick={onContents} disabled={!ready}>
          <ListTree aria-hidden size={18} />
        </button>
        <button className="scene-btn" aria-label={view === "book" ? "Switch to the classic scrolling view" : "Switch to the book view"} onClick={onView} disabled={!ready}>
          {view === "book" ? <ScrollText aria-hidden size={18} /> : <BookOpen aria-hidden size={18} />}
        </button>
        {zoom && <>
          <button className="scene-btn" aria-label="Zoom out" onClick={zoom.out} disabled={!ready}><ZoomOut aria-hidden size={18} /></button>
          <button className="scene-btn" aria-label="Zoom in" onClick={zoom.in} disabled={!ready}><ZoomIn aria-hidden size={18} /></button>
        </>}
        <button className="scene-btn" aria-pressed={marked} aria-label={marked ? "Remove bookmark from this page" : "Bookmark this page"} onClick={onBookmark} disabled={!ready}>
          {marked ? <BookmarkCheck aria-hidden size={18} /> : <BookmarkIcon aria-hidden size={18} />}
        </button>
        <Link className="scene-btn" aria-label="Write a note about this page" to={noteHref}><NotebookPen aria-hidden size={18} /></Link>
        <button className="scene-btn" aria-label={`Bookmarks (${bookmarkCount})`} onClick={onBookmarks} disabled={!ready}><List aria-hidden size={18} /></button>
      </div>
      <div className="scene-card flex items-center rounded-full px-1">
        <button className="scene-btn px-3 text-base font-semibold" aria-label="Reading settings" onClick={onSettings}>
          Aa <ChevronDown aria-hidden size={14} />
        </button>
        <button className="scene-btn" aria-label={paperIsDark ? "Use the light page" : "Use the dark page"} onClick={onToggleTheme} disabled={!ready}>
          {paperIsDark ? <Sun aria-hidden size={18} /> : <Moon aria-hidden size={18} />}
        </button>
        <button className="scene-btn" aria-label={fullscreen ? "Leave full screen" : "Full screen"} onClick={onFullscreen}>
          {fullscreen ? <Minimize aria-hidden size={18} /> : <Maximize aria-hidden size={18} />}
        </button>
      </div>
    </header>
  );
}

export function BottomBar({
  page, total, ready, onPrev, onNext, onGo, percent,
}: {
  page: number; total: number; ready: boolean; onPrev: () => void; onNext: () => void; onGo: (n: number) => void; percent: number;
}) {
  return (
    <footer className="flex items-center justify-between gap-3 pb-[max(0rem,env(safe-area-inset-bottom))]">
      <div className="scene-card flex min-w-0 flex-1 items-center gap-3 rounded-full py-2 pl-2 pr-5 sm:max-w-md">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#3a2a7a]"><BookOpen aria-hidden size={20} className="text-[#d6c9ff]" /></span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">{percent}% read</div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/15" role="progressbar" aria-label="Reading progress" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-gradient-to-r from-[#7c4dff] to-[#5b8cff]" style={{ width: `${percent}%` }} />
          </div>
        </div>
      </div>
      <div className="scene-card flex items-center gap-1 rounded-full p-1">
        <button className="scene-btn size-11 border border-white/15" aria-label="Previous page" onClick={onPrev} disabled={!ready || page <= 1}><ChevronLeft aria-hidden size={20} /></button>
        <label className="flex items-center gap-1 px-2 text-base font-medium">
          <span className="sr-only">Page number</span>
          <input
            key={page} defaultValue={page} inputMode="numeric" aria-label="Page number" disabled={!ready}
            className="h-9 w-12 rounded-lg bg-transparent text-center text-white outline-none focus:bg-white/10 focus-visible:ring-2 focus-visible:ring-[#b4a8ff]"
            onKeyDown={(e) => { if (e.key === "Enter") onGo(Number((e.target as HTMLInputElement).value)); }}
            onBlur={(e) => { const n = Number(e.target.value); if (n && n !== page) onGo(n); }}
          />
          <span className="scene-muted">/ {total || "…"}</span>
        </label>
        <button className="scene-btn size-11 border border-white/15" aria-label="Next page" onClick={onNext} disabled={!ready || page >= total}><ChevronRight aria-hidden size={20} /></button>
      </div>
    </footer>
  );
}

export function SceneCard({ title, icon, onClose, children }: { title: string; icon: ReactNode; onClose?: () => void; children: ReactNode }) {
  return (
    <section aria-label={title} className="scene-card rounded-2xl p-4">
      <div className="mb-3 flex items-center gap-2">
        <span className="text-[#cbbcff]">{icon}</span>
        <h2 className="flex-1 text-base font-semibold">{title}</h2>
        {onClose && <button className="scene-btn !min-h-8 !min-w-8" aria-label={`Hide ${title}`} onClick={onClose}>×</button>}
      </div>
      {children}
    </section>
  );
}
