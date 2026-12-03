import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { ApiError } from "../api/http";
import { useReplies, useTeam, useTicket, useTicketCommand, useTimeline } from "../api/tickets";
import { STATUSES, type TicketDetail, type TicketStatus, type TimelineEntry } from "../api/types";
import { TicketForm } from "../components/TicketForm";
import { Button, Card, EmptyState, ErrorBanner, inputClass, PriorityBadge, SlaBadge, StatusBadge } from "../components/ui";
import {
  CATEGORY_LABELS,
  formatClock,
  formatDateTime,
  formatDuration,
  PRIORITY_LABELS,
  STATUS_LABELS,
} from "../lib/format";
import { useNow } from "../lib/useNow";

export function TicketPage() {
  const id = Number(useParams().id);
  const ticket = useTicket(id);

  if (ticket.isPending) return <EmptyState loading title="Loading ticket…" />;
  // A failed background refresh keeps the page (and any half-written reply);
  // a 404 means the ticket is no longer ours to see.
  const gone = ticket.error instanceof ApiError && ticket.error.status === 404;
  if (ticket.data === undefined || gone) {
    return (
      <div className="space-y-3">
        <ErrorBanner error={ticket.error} />
        <Link to="/tickets" className="text-sm font-medium text-indigo-600 hover:text-indigo-800">
          Back to the queue
        </Link>
      </div>
    );
  }
  return <TicketView ticket={ticket.data} />;
}

function TicketView({ ticket }: { ticket: TicketDetail }) {
  const [tab, setTab] = useState<"conversation" | "timeline">("conversation");

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Link to="/tickets" className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900">
          ← Queue
        </Link>
        <h1 className="text-2xl font-semibold text-slate-900">
          <span className="font-normal tabular-nums text-slate-400">#{ticket.id}</span> {ticket.subject}
        </h1>
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
          <StatusBadge status={ticket.status} />
          <PriorityBadge priority={ticket.priority} />
          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium leading-5 text-slate-600 ring-1 ring-inset ring-slate-200">{CATEGORY_LABELS[ticket.category]}</span>
          <SlaBadge health={ticket.sla.health} />
          <span className="text-slate-500">
            Opened {formatDateTime(ticket.createdAt)} by {ticket.createdBy.name}
          </span>
        </div>
      </div>

      {ticket.archivedAt && (
        <p className="rounded-md border border-slate-300 bg-slate-100 px-3 py-2 text-sm text-slate-700">
          Archived on {formatDateTime(ticket.archivedAt)}. It is hidden from the queue and can't be changed until it is
          restored. Its history is kept.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0 space-y-4">
          <DescriptionCard ticket={ticket} />
          <div className="flex gap-1 border-b border-slate-200">
            {(["conversation", "timeline"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium capitalize transition-colors ${tab === t ? "border-indigo-600 text-slate-900" : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700"}`}
              >
                {t}
              </button>
            ))}
          </div>
          {tab === "conversation" ? <Conversation ticket={ticket} /> : <Timeline ticketId={ticket.id} />}
        </div>

        <aside className="space-y-4">
          <StatusCard ticket={ticket} />
          <SlaCard ticket={ticket} />
          <PeopleCard ticket={ticket} />
          <Card title="Requester">
            <p className="text-sm font-medium text-slate-900">{ticket.requesterName}</p>
            <p className="text-sm text-slate-500">{ticket.requesterEmail}</p>
          </Card>
          <ArchiveCard ticket={ticket} />
        </aside>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function DescriptionCard({ ticket }: { ticket: TicketDetail }) {
  const [editing, setEditing] = useState(false);
  const command = useTicketCommand(ticket.id);

  if (editing) {
    return (
      <Card title="Edit ticket">
        <TicketForm
          initial={{
            subject: ticket.subject,
            description: ticket.description,
            requesterName: ticket.requesterName,
            requesterEmail: ticket.requesterEmail,
            priority: ticket.priority,
            category: ticket.category,
          }}
          submitLabel="Save changes"
          pending={command.isPending}
          error={command.error}
          onCancel={() => setEditing(false)}
          onSubmit={(patch) => command.mutate({ kind: "edit", patch }, { onSuccess: () => setEditing(false) })}
        />
      </Card>
    );
  }
  return (
    <Card
      title="Description"
      actions={
        ticket.permissions.edit && (
          <Button onClick={() => setEditing(true)} className="text-xs">
            Edit
          </Button>
        )
      }
    >
      <p className="whitespace-pre-wrap text-sm">{ticket.description}</p>
    </Card>
  );
}

// ---------------------------------------------------------------------------

type ReplyMode = "public" | "internal" | "customer";

const REPLY_MODES: { mode: ReplyMode; label: string; hint: string }[] = [
  { mode: "public", label: "Reply to customer", hint: "Visible to the customer." },
  { mode: "internal", label: "Internal note", hint: "Only the team sees this." },
  { mode: "customer", label: "Log customer's reply", hint: "Paste what the customer sent. If the ticket is Pending, it goes back to Open and the clock resumes." },
];

function Conversation({ ticket }: { ticket: TicketDetail }) {
  const replies = useReplies(ticket.id);
  const command = useTicketCommand(ticket.id);
  const [body, setBody] = useState("");
  const [mode, setMode] = useState<ReplyMode>("public");

  function submit(e: FormEvent) {
    e.preventDefault();
    command.mutate(
      { kind: "reply", body, isInternal: mode === "internal", fromCustomer: mode === "customer" },
      { onSuccess: () => setBody("") },
    );
  }

  return (
    <div className="space-y-3">
      {replies.isPending && <EmptyState loading title="Loading replies…" />}
      <ErrorBanner error={replies.error} />
      {replies.data?.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white">
          <EmptyState title="No replies yet." />
        </div>
      )}
      <ol className="space-y-3">
        {replies.data?.map((r) => (
          <li
            key={r.id}
            className={`rounded-xl border p-4 shadow-xs ${
              r.isInternal
                ? "border-amber-200 bg-amber-50"
                : r.authorType === "customer"
                  ? "border-sky-200 bg-sky-50"
                  : "border-slate-200 bg-white"
            }`}
          >
            <div className="mb-1 flex flex-wrap items-baseline gap-2 text-xs text-slate-500">
              <span className="font-medium text-slate-800">
                {r.authorType === "customer" ? ticket.requesterName : r.author.name}
              </span>
              {r.isInternal && <span className="rounded-md bg-amber-200 px-1.5 font-medium text-amber-900">Internal note</span>}
              {r.authorType === "customer" && <span>customer · logged by {r.author.name}</span>}
              <span className="ml-auto">{formatDateTime(r.createdAt)}</span>
            </div>
            <p className="whitespace-pre-wrap text-sm">{r.body}</p>
          </li>
        ))}
      </ol>

      {ticket.permissions.reply ? (
        <form onSubmit={submit} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex flex-wrap gap-3 text-sm">
            {REPLY_MODES.map((m) => (
              <label key={m.mode} className="flex cursor-pointer items-center gap-1.5">
                <input type="radio" name="mode" checked={mode === m.mode} onChange={() => setMode(m.mode)} />
                {m.label}
              </label>
            ))}
          </div>
          <p className="text-xs text-slate-500">{REPLY_MODES.find((m) => m.mode === mode)?.hint}</p>
          <textarea required rows={4} value={body} onChange={(e) => setBody(e.target.value)} className={inputClass} />
          <ErrorBanner error={command.error} />
          <Button type="submit" variant="primary" disabled={command.isPending || !body.trim()}>
            {command.isPending ? "Sending…" : "Add reply"}
          </Button>
        </form>
      ) : (
        <p className="text-sm text-slate-500">
          {ticket.archivedAt ? "Restore the ticket to reply." : "You can't reply on this ticket."}
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function Timeline({ ticketId }: { ticketId: number }) {
  const timeline = useTimeline(ticketId);
  if (timeline.isPending) return <EmptyState loading title="Loading timeline…" />;
  if (timeline.isError) return <ErrorBanner error={timeline.error} />;

  return (
    <div className="space-y-2">
      <p className="text-xs text-slate-500">The timeline is append-only: nobody, including supervisors, can edit or delete it.</p>
      <ol className="relative ml-1.5 space-y-4 border-l border-slate-200 pl-5">
        {timeline.data.map((e) => (
          <li key={e.id} className="text-sm">
            <span className="absolute -left-[7px] mt-1.5 h-3 w-3 rounded-full border-2 border-white bg-slate-400 ring-1 ring-slate-200" />
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-medium">{e.actor.name}</span>
              <span>{describeEvent(e)}</span>
              <span className="ml-auto text-xs text-slate-500">{formatDateTime(e.createdAt)}</span>
            </div>
            {e.reply && (
              <blockquote className="mt-1 line-clamp-3 border-l-2 border-slate-300 pl-2 text-slate-600">{e.reply.body}</blockquote>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

function statusLabel(value: string | null): string {
  return value && value in STATUS_LABELS ? STATUS_LABELS[value as TicketStatus] : String(value);
}

function describeEvent(e: TimelineEntry): string {
  switch (e.type) {
    case "created":
      return "created the ticket";
    case "edited": {
      const fields = (e.meta.fields as string[] | undefined) ?? [];
      const priority = e.meta.priority as { from: string; to: string } | undefined;
      const extra = priority
        ? ` (priority ${PRIORITY_LABELS[priority.from as keyof typeof PRIORITY_LABELS]} → ${PRIORITY_LABELS[priority.to as keyof typeof PRIORITY_LABELS]})`
        : "";
      return `edited ${fields.join(", ")}${extra}`;
    }
    case "status_changed": {
      let text = `changed status ${statusLabel(e.from)} → ${statusLabel(e.to)}`;
      if (e.meta.trigger === "customer_reply") text += " because the customer replied";
      if (e.meta.reopened) text += ` (reopened: SLA clock restarted, cycle ${String(e.meta.slaCycle)})`;
      return text;
    }
    case "assigned":
      return e.fromUser ? `reassigned from ${e.fromUser.name} to ${e.toUser?.name}` : `assigned to ${e.toUser?.name}`;
    case "collaborator_added":
      return `added ${e.toUser?.name} as a collaborator`;
    case "collaborator_removed":
      return e.meta.reason === "became_assignee"
        ? `${e.fromUser?.name} stopped being a collaborator (became the assignee)`
        : `removed ${e.fromUser?.name} as a collaborator`;
    case "reply_added":
      if (e.reply?.authorType === "customer") return "logged a reply from the customer";
      return e.reply?.isInternal ? "added an internal note" : "replied to the customer";
    case "archived":
      return "archived the ticket";
    case "restored":
      return "restored the ticket";
    case "alert_acknowledged":
      return `acknowledged the SLA alert (cycle ${String(e.meta.slaCycle)})`;
  }
}

// ---------------------------------------------------------------------------

function StatusCard({ ticket }: { ticket: TicketDetail }) {
  const command = useTicketCommand(ticket.id);
  const [other, setOther] = useState<TicketStatus | "">("");
  const canMove = (to: TicketStatus) => (to === "closed" ? ticket.permissions.close : ticket.permissions.changeStatus);
  const legal = ticket.allowedStatuses.filter(canMove);
  const anyPermission = ticket.permissions.changeStatus || ticket.permissions.close;

  return (
    <Card title="Status">
      <div className="space-y-3">
        <StatusBadge status={ticket.status} />
        {ticket.status === "closed" && ticket.reopenUntil && (
          <p className="text-xs text-slate-500">
            {ticket.allowedStatuses.includes("open")
              ? `Can be reopened until ${formatDateTime(ticket.reopenUntil)}.`
              : `The reopen window ended ${formatDateTime(ticket.reopenUntil)}; it stays closed.`}
          </p>
        )}
        {legal.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {legal.map((to) => (
              <Button key={to} disabled={command.isPending} onClick={() => command.mutate({ kind: "status", to })}>
                {moveLabel(ticket.status, to)}
              </Button>
            ))}
          </div>
        )}
        {anyPermission && (
          // Every other move is still offered here on purpose: the server decides and explains.
          <div className="flex gap-2">
            <select value={other} onChange={(e) => setOther(e.target.value as TicketStatus | "")} className={`${inputClass} py-1`}>
              <option value="">Other move…</option>
              {STATUSES.filter((s) => s !== ticket.status && !legal.includes(s)).map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </select>
            <Button disabled={!other || command.isPending} onClick={() => other && command.mutate({ kind: "status", to: other })}>
              Try
            </Button>
          </div>
        )}
        <ErrorBanner error={command.error} />
      </div>
    </Card>
  );
}

function moveLabel(from: TicketStatus, to: TicketStatus): string {
  if (to === "open") return from === "new" ? "Start (Open)" : from === "pending" ? "Back to Open" : "Reopen";
  if (to === "pending") return "Wait on customer (Pending)";
  if (to === "resolved") return "Resolve";
  if (to === "closed") return "Close";
  return STATUS_LABELS[to];
}

function SlaCard({ ticket }: { ticket: TicketDetail }) {
  const command = useTicketCommand(ticket.id);
  const { sla } = ticket;
  const alerting = sla.health === "at_risk" || sla.health === "breached";
  const running = sla.dueAt !== null;
  const now = useNow(1000, running);
  // While the clock runs, both numbers follow from the due time, so they tick
  // between fetches and always add up to the target. Stopped: the server's total.
  const leftS = sla.dueAt ? Math.ceil((new Date(sla.dueAt).getTime() - now) / 1000) : 0;
  const usedS = running ? sla.targetS - leftS : sla.elapsedS;

  return (
    <Card title="Response clock">
      <div className="space-y-2 text-sm">
        <SlaBadge health={sla.health} />
        <p>
          Target {formatDuration(sla.targetS)} for {PRIORITY_LABELS[ticket.priority].toLowerCase()} priority.
        </p>
        <p className="text-slate-600">
          Used <span className="tabular-nums">{formatClock(usedS)}</span> in cycle {sla.cycle}
          {running && (
            <>
              {" · "}
              <span
                className={`tabular-nums ${leftS < 0 ? "font-semibold text-red-700" : sla.health === "at_risk" ? "font-semibold text-amber-800" : ""}`}
              >
                {leftS >= 0 ? `due in ${formatClock(leftS)}` : `overdue by ${formatClock(-leftS)}`}
              </span>
            </>
          )}
          .
        </p>
        {sla.health === "paused" && (
          <p className="text-xs text-slate-500">
            {ticket.status === "pending"
              ? "Paused while waiting on the customer."
              : "Stopped: the ticket is resolved or closed."}
          </p>
        )}
        {ticket.breachEmail && (
          <p className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-800">
            Breach email sent to {ticket.breachEmail.recipients.join(", ")} on {formatDateTime(ticket.breachEmail.sentAt)}.
          </p>
        )}
        {alerting && sla.acknowledged && <p className="text-xs text-slate-500">Alert acknowledged for this cycle.</p>}
        {alerting && !sla.acknowledged && ticket.permissions.acknowledgeAlert && (
          <Button disabled={command.isPending} onClick={() => command.mutate({ kind: "acknowledgeAlert" })}>
            Acknowledge alert
          </Button>
        )}
        <ErrorBanner error={command.error} />
      </div>
    </Card>
  );
}

function PeopleCard({ ticket }: { ticket: TicketDetail }) {
  const team = useTeam();
  const command = useTicketCommand(ticket.id);
  const [assignTo, setAssignTo] = useState("");
  const [collaborator, setCollaborator] = useState("");
  const agents = (team.data ?? []).filter((u) => u.role === "agent");
  const involved = new Set([ticket.assigneeId, ...ticket.collaborators.map((c) => c.id)]);

  return (
    <Card title="People">
      <div className="space-y-4 text-sm">
        <div className="space-y-2">
          <p className="text-slate-500">Assignee</p>
          <p className="font-medium">{ticket.assignee?.name ?? "Unassigned"}</p>
          {ticket.permissions.claim && (
            <Button variant="primary" disabled={command.isPending} onClick={() => command.mutate({ kind: "claim" })}>
              Assign to me
            </Button>
          )}
          {ticket.permissions.assign && (
            <div className="flex gap-2">
              <select value={assignTo} onChange={(e) => setAssignTo(e.target.value)} className={`${inputClass} py-1`}>
                <option value="">Reassign to…</option>
                {agents
                  .filter((a) => a.id !== ticket.assigneeId)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
              <Button
                disabled={!assignTo || command.isPending}
                onClick={() => command.mutate({ kind: "assign", assigneeId: Number(assignTo) }, { onSuccess: () => setAssignTo("") })}
              >
                Assign
              </Button>
            </div>
          )}
        </div>

        <div className="space-y-2">
          <p className="text-slate-500">Collaborators</p>
          {ticket.collaborators.length === 0 && <p className="text-slate-400">None</p>}
          <ul className="space-y-1">
            {ticket.collaborators.map((c) => (
              <li key={c.id} className="flex items-center justify-between">
                <span>{c.name}</span>
                {ticket.permissions.removeCollaborator && (
                  <button
                    type="button"
                    className="text-xs text-red-700 hover:underline"
                    disabled={command.isPending}
                    onClick={() => command.mutate({ kind: "removeCollaborator", userId: c.id })}
                  >
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
          {ticket.permissions.addCollaborator && (
            <div className="flex gap-2">
              <select value={collaborator} onChange={(e) => setCollaborator(e.target.value)} className={`${inputClass} py-1`}>
                <option value="">Add collaborator…</option>
                {agents
                  .filter((a) => !involved.has(a.id))
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
              <Button
                disabled={!collaborator || command.isPending}
                onClick={() =>
                  command.mutate({ kind: "addCollaborator", userId: Number(collaborator) }, { onSuccess: () => setCollaborator("") })
                }
              >
                Add
              </Button>
            </div>
          )}
        </div>
        <ErrorBanner error={command.error} />
      </div>
    </Card>
  );
}

function ArchiveCard({ ticket }: { ticket: TicketDetail }) {
  const command = useTicketCommand(ticket.id);
  const archived = ticket.archivedAt !== null;
  if (archived ? !ticket.permissions.restore : !ticket.permissions.archive) return null;

  return (
    <Card>
      <div className="space-y-2">
        <Button
          variant={archived ? "secondary" : "danger"}
          disabled={command.isPending}
          onClick={() => command.mutate({ kind: archived ? "restore" : "archive" })}
        >
          {archived ? "Restore ticket" : "Archive ticket"}
        </Button>
        <p className="text-xs text-slate-500">
          {archived ? "Puts it back in the queue." : "Hides it from the queue and dashboard. Nothing is deleted."}
        </p>
        <ErrorBanner error={command.error} />
      </div>
    </Card>
  );
}
