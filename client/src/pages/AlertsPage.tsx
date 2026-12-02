import { Link } from "react-router";
import { useAcknowledgeAlert, useAlerts } from "../api/insights";
import { Button, ErrorBanner, PriorityBadge, SlaBadge } from "../components/ui";
import { formatDue, formatDuration } from "../lib/format";

export function AlertsPage() {
  const alerts = useAlerts();
  const ack = useAcknowledgeAlert();

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">SLA alerts</h1>
        <p className="text-sm text-slate-600">
          Tickets past their response target, or in the last quarter of it. Acknowledging clears the alert for this
          response cycle; if the ticket is later reopened and breaches again, it comes back. Pending tickets never
          alert: their clock is paused while the customer has the ball.
        </p>
      </div>

      <ErrorBanner error={alerts.error ?? ack.error} />

      {alerts.data?.length === 0 && (
        <p className="rounded-lg border border-slate-200 bg-white px-4 py-8 text-center text-slate-500">
          No tickets are at risk or breaching. 🎉
        </p>
      )}

      {!!alerts.data?.length && (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">Ticket</th>
                <th className="px-3 py-2">Priority</th>
                <th className="px-3 py-2">Assignee</th>
                <th className="px-3 py-2">Clock</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {alerts.data.map((a) => (
                <tr key={a.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-3 py-2">
                    <Link to={`/tickets/${a.id}`} className="font-medium hover:underline">
                      <span className="text-slate-400">#{a.id}</span> {a.subject}
                    </Link>
                  </td>
                  <td className="px-3 py-2">
                    <PriorityBadge priority={a.priority} />
                  </td>
                  <td className="px-3 py-2">{a.assignee?.name ?? <span className="text-slate-400">Unassigned</span>}</td>
                  <td className="px-3 py-2">
                    <SlaBadge health={a.sla.health} />
                    <div className="text-xs text-slate-500">
                      {a.sla.dueAt && formatDue(a.sla.dueAt)} · target {formatDuration(a.sla.targetS)}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right">
                    {a.canAcknowledge ? (
                      <Button disabled={ack.isPending} onClick={() => ack.mutate(a.id)}>
                        Acknowledge
                      </Button>
                    ) : (
                      <span className="text-xs text-slate-400">Assignee acknowledges</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
