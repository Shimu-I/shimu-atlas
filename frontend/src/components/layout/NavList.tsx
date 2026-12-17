import { NavLink } from "react-router-dom";
import { GROUPS, NAV } from "../../lib/nav";
import { prefetchProps } from "../../lib/prefetch";

/** Shared by the desktop sidebar and the mobile drawer. `labels` controls text visibility. */
export function NavList({ labels, onNavigate }: { labels: "always" | "wide" | "never"; onNavigate?: () => void }) {
  const labelClass = labels === "always" ? "" : labels === "wide" ? "hidden lg:inline" : "sr-only";
  return (
    <nav aria-label="Main" className="flex flex-col gap-5">
      {GROUPS.map((g) => (
        <div key={g}>
          <h2 className={`mb-1 px-3 text-xs font-semibold uppercase tracking-wider text-muted ${labelClass}`}>{g}</h2>
          <ul className="flex flex-col gap-1">
            {NAV.filter((n) => n.group === g).map(({ to, label, icon: Icon, soon }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  end={to === "/"}
                  onClick={onNavigate}
                  viewTransition
                  {...prefetchProps(to)}
                  title={label}
                  className={({ isActive }) =>
                    `flex min-h-11 items-center gap-3 rounded-control px-3 text-sm transition-colors ${
                      isActive ? "bg-brand font-medium text-on-accent shadow-md" : "text-fg hover:bg-surface-2"
                    }`}
                >
                  <Icon aria-hidden size={18} className="shrink-0" />
                  <span className={`flex-1 ${labelClass}`}>{label}</span>
                  {soon && <span className={`rounded-full border border-current px-1.5 text-[10px] uppercase tracking-wide opacity-70 ${labelClass}`}>Soon</span>}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}
