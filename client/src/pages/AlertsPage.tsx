import { Link } from "react-router";
import { useAcknowledgeAlert, useAlerts } from "../api/insights";
import { Button, EmptyState, ErrorBanner, PriorityBadge, SlaBadge, slaRowClass, tableHeadClass, tableWrapClass } from "../components/ui";
import { formatDue, formatDuration } from "../lib/format";

export function AlertsPage() {
  const alerts = useAlerts();
  const ack = useAcknowledgeAlert();

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">SLA alerts</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          Tickets past their response target, or in the last quarter of it. Acknowledging clears the alert for this
          response cycle; if the ticket is later reopened and breaches again, it comes back. Pending tickets never
          alert: their clock is paused while the customer has the ball.
        </p>
      </div>

      <ErrorBanner error={alerts.error ?? ack.error} />

      {alerts.isPending && (
        <div className={tableWrapClass}>
          <EmptyState loading title="Loading alerts…" />
        </div>
      )}

      {alerts.data?.length === 0 && (
        <div className={tableWrapClass}>
          <EmptyState title="All clear" hint="No tickets are at risk or breaching their response target." />
        </div>
      )}

      {!!alerts.data?.length && (
        <div className={tableWrapClass}>
          <table className="data-table w-full text-left text-sm">
            <thead className={tableHeadClass}>
              <tr>
                <th>Ticket</th>
                <th>Priority</th>
                <th>Assignee</th>
                <th>Clock</th>
                <th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {alerts.data.map((a) => (
                <tr key={a.id} className={`border-b border-slate-100 last:border-0 ${slaRowClass(a.sla.health)}`}>
                  <td>
                    <Link to={`/tickets/${a.id}`} className="font-medium text-slate-900 hover:text-indigo-700">
                      <span className="font-normal tabular-nums text-slate-400">#{a.id}</span> {a.subject}
                    </Link>
                  </td>
                  <td>
                    <PriorityBadge priority={a.priority} />
                  </td>
                  <td>{a.assignee?.name ?? <span className="text-slate-400">Unassigned</span>}</td>
                  <td>
                    <SlaBadge health={a.sla.health} />
                    <div className="mt-1 whitespace-nowrap text-xs text-slate-500">
                      {a.sla.dueAt && formatDue(a.sla.dueAt)} · target {formatDuration(a.sla.targetS)}
                    </div>
                  </td>
                  <td className="text-right align-middle">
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
