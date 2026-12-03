import { Link } from "react-router";
import { useDashboard } from "../api/insights";
import { useMe } from "../auth/useAuth";
import { ResolvedChart } from "../components/ResolvedChart";
import { Card, ErrorBanner, PageLoading, StatusBadge } from "../components/ui";
import { formatDateTime } from "../lib/format";

const SERIES = "#6366f1";

export function DashboardPage() {
  const { data: me } = useMe();
  const dashboard = useDashboard();

  if (dashboard.isPending) return <PageLoading label="Loading dashboard…" />;
  if (dashboard.isError) return <ErrorBanner error={dashboard.error} />;
  const d = dashboard.data;
  const maxStatus = Math.max(1, ...d.byStatus.map((s) => s.count));

  return (
    <div className={`space-y-4 ${dashboard.isRefetching ? "opacity-90" : ""}`}>
      <div className="flex flex-wrap items-baseline gap-3">
        <h1 className="text-2xl font-semibold text-slate-900">Dashboard</h1>
        <span className="text-sm text-slate-500">
          {me?.role === "supervisor" ? "Whole team" : "Tickets you can see"} · archived tickets excluded · as of{" "}
          {formatDateTime(d.generatedAt)}
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Open tickets" value={d.headline.open} note="New or Open" to="/tickets?status=new,open" />
        <StatTile label="Pending on customer" value={d.headline.pending} note="Clock paused" to="/tickets?status=pending" />
        <StatTile label="Resolved this week" value={d.headline.resolvedThisWeek} note="Since Monday, UTC" />
        <StatTile
          label="Breaching response time"
          value={d.headline.breaching}
          note={`${d.headline.atRisk} more at risk`}
          to="/alerts"
          critical={d.headline.breaching > 0}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Tickets resolved per week">
          <ResolvedChart data={d.resolvedPerWeek} />
        </Card>

        <Card title="Tickets by status">
          <ul className="space-y-2.5">
            {d.byStatus.map((s) => (
              <li key={s.status} className="grid grid-cols-[96px_1fr] items-center gap-3 text-sm">
                <Link to={`/tickets?status=${s.status}`} className="rounded-md hover:opacity-80">
                  <StatusBadge status={s.status} />
                </Link>
                <div className="flex items-center gap-2" title={`${s.count} tickets`}>
                  {s.count > 0 && (
                    <div
                      className="h-4 rounded-r-md"
                      style={{ width: `${(s.count / maxStatus) * 85}%`, background: SERIES }}
                    />
                  )}
                  <span className="tabular-nums text-slate-700">{s.count}</span>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card title="Workload by agent">
        <div className="-mx-5 overflow-x-auto px-5">
        <table className="w-full min-w-[520px] text-left text-sm tabular-nums">
          <thead className="text-[11px] uppercase tracking-wider text-slate-500">
            <tr>
              <th className="py-2.5">Agent</th>
              <th className="py-2.5 text-right">New / Open</th>
              <th className="py-2.5 text-right">Pending</th>
              <th className="py-2.5 text-right">Resolved, awaiting close</th>
              <th className="py-2.5 text-right">Breaching</th>
            </tr>
          </thead>
          <tbody>
            {d.byAgent.map((a) => (
              <tr key={a.id} className="border-t border-slate-100">
                <td className="py-2.5">
                  <Link to={`/tickets?assignee=${a.id}`} className="font-medium text-slate-900 hover:text-indigo-700">
                    {a.name}
                  </Link>
                </td>
                <td className="py-2.5 text-right">{a.active}</td>
                <td className="py-2.5 text-right">{a.pending}</td>
                <td className="py-2.5 text-right">{a.resolved}</td>
                <td className="py-2.5 text-right">
                  <Breaching n={a.breaching} />
                </td>
              </tr>
            ))}
            <tr className="border-t border-slate-200 text-slate-600">
              <td className="py-2.5">
                <Link to="/tickets?assignee=none" className="hover:text-indigo-700">
                  Unassigned
                </Link>
              </td>
              <td className="py-2.5 text-right">{d.unassigned.active}</td>
              <td className="py-2.5 text-right">{d.unassigned.pending}</td>
              <td className="py-2.5 text-right">—</td>
              <td className="py-2.5 text-right">
                <Breaching n={d.unassigned.breaching} />
              </td>
            </tr>
          </tbody>
        </table>
        </div>
      </Card>
    </div>
  );
}

/** Status is never color alone: the icon and the word go with the red. */
function Breaching({ n }: { n: number }) {
  if (n === 0) return <span className="text-slate-400">0</span>;
  return (
    <span className="font-semibold text-red-700">
      <span aria-hidden>⚠ </span>
      {n}
    </span>
  );
}

function StatTile({ label, value, note, to, critical }: { label: string; value: number; note: string; to?: string; critical?: boolean }) {
  const body = (
    <div
      className={`h-full rounded-xl border bg-white p-5 shadow-xs transition ${critical ? "border-red-300 bg-red-50/40 ring-1 ring-red-200" : "border-slate-200"} ${to ? "hover:border-slate-300 hover:shadow-sm" : ""}`}
    >
      <p className="text-sm font-medium text-slate-500">{label}</p>
      <p className={`mt-2 text-3xl font-semibold tracking-tight tabular-nums ${critical ? "text-red-700" : "text-slate-900"}`}>{value.toLocaleString()}</p>
      <p className={`mt-1 text-xs ${critical ? "font-medium text-red-700" : "text-slate-500"}`}>
        {critical && <span aria-hidden>⚠ </span>}
        {note}
      </p>
    </div>
  );
  return to ? (
    <Link to={to} className="block rounded-xl">
      {body}
    </Link>
  ) : (
    body
  );
}
