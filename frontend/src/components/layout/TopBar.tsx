import { Menu, Moon, Search, Sun } from "lucide-react";
import { useTheme } from "../../lib/theme";

export function TopBar({ onSearch, username, sidebarHidden, onShowSidebar }: {
  onSearch: () => void; username?: string; sidebarHidden?: boolean; onShowSidebar?: () => void;
}) {
  const { theme, toggle } = useTheme();
  const mac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);
  return (
    <div className="sticky top-0 z-20 flex items-center gap-3 px-4 py-3 md:px-8">
      {sidebarHidden && (
        <button onClick={onShowSidebar} aria-label="Show sidebar"
          className="glass-flat hidden size-11 items-center justify-center rounded-control hover:bg-surface-2 md:flex">
          <Menu size={18} />
        </button>
      )}
      <button
        onClick={onSearch}
        aria-label="Search and commands"
        className="glass-flat flex min-h-11 flex-1 items-center gap-2.5 rounded-full px-4 text-left text-sm text-muted hover:bg-surface-2 md:max-w-md"
      >
        <Search aria-hidden size={16} />
        <span className="flex-1">Search your library…</span>
        <kbd className="hidden rounded border border-line px-1.5 text-xs md:inline">{mac ? "⌘" : "Ctrl"} K</kbd>
      </button>
      <div className="ml-auto flex items-center gap-2">
        {username && <span className="hidden px-2 text-sm text-muted sm:inline">{username}</span>}
        <button onClick={toggle} aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          className="glass-flat flex size-11 items-center justify-center rounded-full hover:bg-surface-2">
          {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
        </button>
      </div>
    </div>
  );
}
