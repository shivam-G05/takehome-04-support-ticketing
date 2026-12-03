import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useBulk, useQueue, type BulkResponse, type QueueItem } from "../api/queue";
import { useTeam } from "../api/tickets";
import { CATEGORIES, PRIORITIES, STATUSES } from "../api/types";
import { useMe } from "../auth/useAuth";
import {
  Button,
  buttonBase,
  buttonVariants,
  EmptyState,
  ErrorBanner,
  fieldClass,
  inputClass,
  PriorityBadge,
  SlaBadge,
  slaRowClass,
  StatusBadge,
  tableHeadClass,
  tableWrapClass,
} from "../components/ui";
import { CATEGORY_LABELS, formatDateTime, formatDue, PRIORITY_LABELS, STATUS_LABELS } from "../lib/format";

const PAGE_SIZE = 25;

/**
 * The shared queue ("all") and "My tickets" ("mine"). Every filter lives in the
 * URL and goes to the server as-is; the browser never filters or sorts rows.
 */
export function QueuePage({ scope }: { scope: "all" | "mine" }) {
  const { data: me } = useMe();
  const [params, setParams] = useSearchParams();
  const team = useTeam();
  const agents = (team.data ?? []).filter((u) => u.role === "agent");
  const isSupervisor = me?.role === "supervisor";

  const serverQuery = useMemo(() => {
    const q = new URLSearchParams(params);
    if (scope === "mine") q.set("scope", "mine");
    q.set("pageSize", String(PAGE_SIZE));
    return q.toString();
  }, [params, scope]);
  const queue = useQueue(serverQuery);

  /** Change one filter; any filter change goes back to page 1. */
  function setParam(key: string, value: string | null) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    setParams(next, { replace: key === "q" });
  }
  const multi = (key: string) => (params.get(key) ?? "").split(",").filter(Boolean);
  function toggle(key: string, value: string) {
    const current = multi(key);
    const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
    setParam(key, next.join(","));
  }

  // Search box: type freely, send to the server after a short pause.
  const [search, setSearch] = useState(params.get("q") ?? "");
  useEffect(() => {
    const id = setTimeout(() => {
      if (search.trim() !== (params.get("q") ?? "")) setParam("q", search.trim() || null);
    }, 300);
    return () => clearTimeout(id);
  }, [search]);

  // Selection is per result set: changing filters or page clears it.
  const [selected, setSelected] = useState<Set<number>>(new Set());
  useEffect(() => setSelected(new Set()), [serverQuery]);
  // Kept here, not in the bulk bar: the bar disappears once the selection clears.
  const [bulkResult, setBulkResult] = useState<BulkResponse | null>(null);

  const page = Number(params.get("page") ?? 1);
  const data = queue.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  const exportQuery = new URLSearchParams(serverQuery);
  exportQuery.delete("page");
  exportQuery.delete("pageSize");
  const archivedView = params.get("archived") === "only";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold text-slate-900">{scope === "mine" ? "My tickets" : archivedView ? "Archived tickets" : "Queue"}</h1>
        {scope === "mine" && <span className="text-sm text-slate-500">Assigned to you or shared with you</span>}
        <div className="ml-auto flex gap-2">
          <a href={`/api/tickets/export.csv?${exportQuery}`} className={`${buttonBase} ${buttonVariants.secondary}`}>
            Export CSV
          </a>
          <Link to="/tickets/new" className={`${buttonBase} ${buttonVariants.primary}`}>
            New ticket
          </Link>
        </div>
      </div>

      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap gap-2">
          <input
            type="search"
            placeholder="Search subject and description…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={`${inputClass} sm:max-w-sm`}
          />
          <select value={params.get("category") ?? ""} onChange={(e) => setParam("category", e.target.value)} className={fieldClass}>
            <option value="">All categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
          <select value={params.get("assignee") ?? ""} onChange={(e) => setParam("assignee", e.target.value)} className={fieldClass}>
            <option value="">Any assignee</option>
            <option value="none">Unassigned</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.id === me?.id ? `${a.name} (me)` : a.name}
              </option>
            ))}
          </select>
          <select
            value={`${params.get("sort") ?? "updated"}:${params.get("dir") ?? "desc"}`}
            onChange={(e) => {
              const [sort, dir] = e.target.value.split(":");
              const next = new URLSearchParams(params);
              next.set("sort", sort!);
              next.set("dir", dir!);
              next.delete("page");
              setParams(next);
            }}
            className={fieldClass}
          >
            <option value="updated:desc">Recently updated</option>
            <option value="updated:asc">Least recently updated</option>
            <option value="created:desc">Newest first</option>
            <option value="created:asc">Oldest first</option>
            <option value="priority:desc">Highest priority</option>
            <option value="priority:asc">Lowest priority</option>
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-slate-100 pt-3 text-sm">
          <ChipGroup label="Status" values={STATUSES} labels={STATUS_LABELS} active={multi("status")} onToggle={(v) => toggle("status", v)} />
          <ChipGroup label="Priority" values={PRIORITIES} labels={PRIORITY_LABELS} active={multi("priority")} onToggle={(v) => toggle("priority", v)} />
          <label className="flex cursor-pointer items-center gap-2 text-slate-600">
            <input type="checkbox" checked={archivedView} onChange={(e) => setParam("archived", e.target.checked ? "only" : null)} />
            Show archived only
          </label>
          {params.size > 0 && (
            <button type="button" className="text-sm font-medium text-indigo-600 hover:text-indigo-800" onClick={() => { setSearch(""); setParams(new URLSearchParams()); }}>
              Clear filters
            </button>
          )}
        </div>
      </div>

      {isSupervisor && selected.size > 0 && (
        <BulkBar
          ids={[...selected]}
          agents={agents}
          onResult={(res) => {
            setBulkResult(res);
            setSelected(new Set());
          }}
        />
      )}
      {bulkResult && <BulkResultPanel result={bulkResult} onDismiss={() => setBulkResult(null)} />}

      <ErrorBanner error={queue.error} />

      <div className={tableWrapClass}>
        <table className="data-table w-full text-left text-sm">
          <thead className={tableHeadClass}>
            <tr>
              {isSupervisor && (
                <th className="w-10">
                  <input
                    type="checkbox"
                    aria-label="Select all on this page"
                    checked={!!data?.items.length && data.items.every((i) => selected.has(i.id))}
                    onChange={(e) => setSelected(new Set(e.target.checked ? data?.items.map((i) => i.id) : []))}
                  />
                </th>
              )}
              <th>Ticket</th>
              <th>Status</th>
              <th>Priority</th>
              <th>Assignee</th>
              <th>Response clock</th>
              <th>Updated</th>
            </tr>
          </thead>
          <tbody className={queue.isPlaceholderData ? "opacity-60" : ""}>
            {data?.items.map((t) => (
              <Row
                key={t.id}
                ticket={t}
                selectable={isSupervisor}
                selected={selected.has(t.id)}
                onSelect={(on) =>
                  setSelected((s) => {
                    const next = new Set(s);
                    if (on) next.add(t.id);
                    else next.delete(t.id);
                    return next;
                  })
                }
              />
            ))}
            {data?.items.length === 0 && (
              <tr className="hover:!bg-transparent">
                <td colSpan={7}>
                  <EmptyState title="No tickets match these filters." hint="Try removing a filter or searching for something else." />
                </td>
              </tr>
            )}
            {queue.isPending && (
              <tr className="hover:!bg-transparent">
                <td colSpan={7}>
                  <EmptyState loading title="Loading…" />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {data && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600">
          <span>
            {data.total === 0
              ? "0 tickets"
              : `Showing ${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, data.total)} of ${data.total} tickets`}
          </span>
          <div className="flex items-center gap-2">
            <Button disabled={page <= 1} onClick={() => setParam("page", String(page - 1))}>
              Previous
            </Button>
            <span className="tabular-nums">
              Page {page} of {pages}
            </span>
            <Button disabled={page >= pages} onClick={() => setParam("page", String(page + 1))}>
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function ChipGroup<T extends string>({
  label,
  values,
  labels,
  active,
  onToggle,
}: {
  label: string;
  values: readonly T[];
  labels: Record<T, string>;
  active: string[];
  onToggle: (value: T) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      <span className="mr-1 text-xs font-medium uppercase tracking-wide text-slate-500">{label}</span>
      {values.map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={active.includes(v)}
          onClick={() => onToggle(v)}
          className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${active.includes(v) ? "border-indigo-600 bg-indigo-600 text-white hover:bg-indigo-700" : "border-slate-300 bg-white text-slate-600 hover:border-slate-400 hover:bg-slate-50"}`}
        >
          {labels[v]}
        </button>
      ))}
    </div>
  );
}

function Row({ ticket: t, selectable, selected, onSelect }: { ticket: QueueItem; selectable: boolean; selected: boolean; onSelect: (on: boolean) => void }) {
  return (
    <tr className={`border-b border-slate-100 last:border-0 ${slaRowClass(t.sla.health)} ${selected ? "!bg-indigo-50/60" : ""}`}>
      {selectable && (
        <td>
          <input type="checkbox" aria-label={`Select ticket ${t.id}`} checked={selected} onChange={(e) => onSelect(e.target.checked)} />
        </td>
      )}
      <td>
        <Link to={`/tickets/${t.id}`} className="font-medium text-slate-900 hover:text-indigo-700">
          <span className="font-normal tabular-nums text-slate-400">#{t.id}</span> {t.subject}
        </Link>
        <div className="mt-0.5 text-xs text-slate-500">
          {CATEGORY_LABELS[t.category]} · {t.requesterName}
        </div>
      </td>
      <td>
        <StatusBadge status={t.status} />
      </td>
      <td>
        <PriorityBadge priority={t.priority} />
      </td>
      <td>{t.assignee?.name ?? <span className="text-slate-400">Unassigned</span>}</td>
      <td>
        <SlaBadge health={t.sla.health} />
        {t.sla.dueAt && <div className="mt-1 text-xs text-slate-500">{formatDue(t.sla.dueAt)}</div>}
      </td>
      <td className="whitespace-nowrap text-slate-500">{formatDateTime(t.updatedAt)}</td>
    </tr>
  );
}

type BulkBarProps = { ids: number[]; agents: { id: number; name: string }[]; onResult: (res: BulkResponse) => void };

function BulkBar({ ids, agents, onResult }: BulkBarProps) {
  const bulk = useBulk();
  const [assignee, setAssignee] = useState("");

  function run(cmd: Parameters<typeof bulk.mutate>[0]) {
    bulk.mutate(cmd, { onSuccess: onResult });
  }

  return (
    <div className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 font-medium text-indigo-900">{ids.length} selected</span>
        <select value={assignee} onChange={(e) => setAssignee(e.target.value)} className={`${fieldClass} py-1`}>
          <option value="">Reassign to…</option>
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <Button disabled={!assignee || bulk.isPending} onClick={() => run({ action: "assign", ticketIds: ids, assigneeId: Number(assignee) })}>
          Reassign
        </Button>
        <Button variant="danger" disabled={bulk.isPending} onClick={() => run({ action: "close", ticketIds: ids })}>
          Close
        </Button>
      </div>
      <ErrorBanner error={bulk.error} />
    </div>
  );
}

/** What happened to each selected ticket: done, or refused and why. */
function BulkResultPanel({ result, onDismiss }: { result: BulkResponse; onDismiss: () => void }) {
  return (
    <div role="status" className="rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-xs">
      <div className="mb-2 flex items-center justify-between">
        <strong>
          {result.succeeded} succeeded, {result.failed} refused
        </strong>
        <button type="button" onClick={onDismiss} className="text-xs text-slate-500 underline">
          Dismiss
        </button>
      </div>
      <ul className="space-y-1">
        {result.results.map((r) => (
          <li key={r.ticketId} className={r.ok ? "text-emerald-700" : "text-red-700"}>
            {r.ok ? "✓" : "✗"}{" "}
            <Link to={`/tickets/${r.ticketId}`} className="underline">
              #{r.ticketId}
            </Link>
            {r.ok ? " done" : ` — ${r.reason}`}
          </li>
        ))}
      </ul>
    </div>
  );
}
