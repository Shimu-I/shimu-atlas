import { ChevronsLeft, ChevronsRight, PanelLeftClose } from "lucide-react";
import { BrandIcon } from "../../lib/nav";
import { NavList } from "./NavList";

export type SidebarMode = "open" | "rail" | "hidden";

export function Brand({ showText }: { showText: boolean }) {
  return (
    <div className="flex items-center gap-2.5 px-3">
      <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-control bg-brand text-on-accent shadow-md">
        <BrandIcon size={20} />
      </span>
      {showText && <div className="font-display text-lg font-semibold leading-tight text-heading">Shimu Atlas</div>}
    </div>
  );
}

/** Desktop/tablet sidebar with three states: full, icon rail, hidden (a hamburger in the top bar brings it back). */
export function Sidebar({ mode, onMode }: { mode: SidebarMode; onMode: (m: SidebarMode) => void }) {
  if (mode === "hidden") return null;
  const rail = mode === "rail";
  const width = rail ? "w-[4.5rem]" : "w-[4.5rem] lg:w-64";
  const btn = "flex min-h-11 w-full items-center gap-3 rounded-control px-3 text-sm text-muted hover:bg-surface-2 hover:text-fg";
  return (
    <aside aria-label="Sidebar" className={`sticky top-0 hidden h-dvh shrink-0 flex-col gap-6 overflow-y-auto border-r border-line bg-sidebar/70 py-5 backdrop-blur-xl md:flex ${width}`}>
      <div className={rail ? "hidden" : "hidden lg:block"}><Brand showText /></div>
      <div className={rail ? "px-1" : "px-1 lg:hidden"}><Brand showText={false} /></div>
      <div className="flex-1 px-2"><NavList labels={rail ? "never" : "wide"} /></div>
      <div className="flex flex-col gap-1 px-2">
        <button className={`${btn} hidden lg:flex`} onClick={() => onMode(rail ? "open" : "rail")}
          aria-label={rail ? "Expand sidebar" : "Collapse sidebar to icons"}>
          {rail ? <ChevronsRight size={18} /> : <ChevronsLeft size={18} />}
          {!rail && <span>Collapse</span>}
        </button>
        <button className={btn} onClick={() => onMode("hidden")} aria-label="Hide sidebar">
          <PanelLeftClose size={18} />
          {!rail && <span className="hidden lg:inline">Hide</span>}
        </button>
      </div>
    </aside>
  );
}
