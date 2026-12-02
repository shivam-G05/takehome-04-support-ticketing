import { NavLink, Outlet } from "react-router";
import { useAlertCount } from "../api/insights";
import { useLogout, useMe } from "../auth/useAuth";

type NavItem = { to: string; label: string; agentsOnly?: boolean };

const navItems: NavItem[] = [
  { to: "/", label: "Dashboard" },
  { to: "/tickets", label: "Queue" },
  { to: "/my", label: "My tickets", agentsOnly: true },
  { to: "/alerts", label: "Alerts" },
];

export function Layout() {
  const { data: user } = useMe();
  const logout = useLogout();
  const alertCount = useAlertCount(!!user);

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center gap-6 px-4 py-3">
          <span className="font-semibold">Helpdesk</span>
          <nav className="flex gap-1">
            {navItems
              .filter((item) => !item.agentsOnly || user?.role === "agent")
              .map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end
                  className={({ isActive }) =>
                    `flex items-center gap-1.5 rounded px-3 py-1.5 text-sm ${isActive ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`
                  }
                >
                  {item.label}
                  {item.to === "/alerts" && !!alertCount.data && (
                    <span
                      className="rounded-full bg-red-600 px-1.5 text-xs font-semibold leading-5 text-white"
                      aria-label={`${alertCount.data} tickets at risk or breaching`}
                    >
                      {alertCount.data}
                    </span>
                  )}
                </NavLink>
              ))}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            {user && (
              <>
                <span>{user.name}</span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs uppercase tracking-wide text-slate-600">
                  {user.role}
                </span>
              </>
            )}
            <button
              type="button"
              onClick={() => logout.mutate()}
              disabled={logout.isPending}
              className="rounded border border-slate-300 px-3 py-1.5 hover:bg-slate-100 disabled:opacity-50"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">
        <Outlet />
      </main>
    </div>
  );
}
