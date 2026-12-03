import { Link, NavLink, Outlet } from "react-router";
import { useAlertCount } from "../api/insights";
import { useLogout, useMe } from "../auth/useAuth";

type NavItem = { to: string; label: string; agentsOnly?: boolean };

const navItems: NavItem[] = [
  { to: "/", label: "Dashboard" },
  { to: "/tickets", label: "Queue" },
  { to: "/my", label: "My tickets", agentsOnly: true },
  { to: "/alerts", label: "Alerts" },
];

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

export function Layout() {
  const { data: user } = useMe();
  const logout = useLogout();
  const alertCount = useAlertCount(!!user);

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur supports-[backdrop-filter]:bg-white/75">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4 sm:gap-6">
          <Link to="/" className="flex shrink-0 items-center gap-2 font-semibold text-slate-900">
            <span aria-hidden className="grid h-7 w-7 place-items-center rounded-lg bg-indigo-600 text-white shadow-sm">
              <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                <path d="M3 5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H9l-4 3v-3a2 2 0 0 1-2-2V5Z" />
              </svg>
            </span>
            <span className="hidden sm:inline">Helpdesk</span>
          </Link>
          <nav className="-mx-1 flex min-w-0 flex-1 gap-0.5 overflow-x-auto px-1" aria-label="Main">
            {navItems
              .filter((item) => !item.agentsOnly || user?.role === "agent")
              .map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end
                  className={({ isActive }) =>
                    `flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                      isActive ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                    }`
                  }
                >
                  {item.label}
                  {item.to === "/alerts" && !!alertCount.data && (
                    <span
                      className="min-w-5 rounded-full bg-red-600 px-1.5 text-center text-[11px] font-semibold leading-5 text-white tabular-nums"
                      aria-label={`${alertCount.data} tickets at risk or breaching`}
                    >
                      {alertCount.data}
                    </span>
                  )}
                </NavLink>
              ))}
          </nav>
          <div className="flex shrink-0 items-center gap-3 text-sm">
            {user && (
              <div className="flex items-center gap-2">
                <span
                  aria-hidden
                  className="grid h-8 w-8 place-items-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600 ring-1 ring-slate-200"
                >
                  {initials(user.name)}
                </span>
                <div className="hidden leading-tight md:block">
                  <div className="font-medium text-slate-900">{user.name}</div>
                  <div className="text-xs capitalize text-slate-500">{user.role}</div>
                </div>
                <span className="sr-only md:hidden">
                  {user.name}, {user.role}
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() => logout.mutate()}
              disabled={logout.isPending}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-xs transition-colors hover:bg-slate-50 disabled:opacity-50"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 sm:py-8">
        <Outlet />
      </main>
    </div>
  );
}
