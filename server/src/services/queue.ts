/**
 * The ticket queue: search, filters, sorting and pagination, all in SQL.
 * The list endpoint and the CSV export share this one query builder, so
 * "export what I'm looking at" can't drift from what the list shows.
 */
import { asc, count, desc, eq, getTableColumns, ilike, inArray, isNotNull, isNull, type SQL } from "drizzle-orm";
import { z } from "zod";
import { tickets, users, type Ticket } from "../db/schema.js";
import { CATEGORIES, PRIORITIES, STATUSES, type Actor } from "../domain/types.js";
import type { Database } from "./context.js";
import { slaView, type SlaView, type UserRef } from "./ticket-views.js";
import { allOf, involving, notArchived, visibleTo } from "./visibility.js";

/** Accepts `?status=open,pending` as well as `?status=open&status=pending`. */
const multi = <T extends readonly [string, ...string[]]>(values: T) =>
  z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((v) => (v === undefined ? [] : (Array.isArray(v) ? v : [v]).flatMap((s) => s.split(",")).filter(Boolean)))
    .pipe(z.array(z.enum(values)));

export const QueueFilters = z.object({
  q: z.string().trim().max(200).optional(),
  status: multi(STATUSES),
  priority: multi(PRIORITIES),
  category: multi(CATEGORIES),
  /** An agent's id, "me", or "none" for unassigned. */
  assignee: z.union([z.enum(["me", "none"]), z.coerce.number().int().positive()]).optional(),
  /** "mine": tickets where I am the assignee or a collaborator. */
  scope: z.enum(["all", "mine"]).default("all"),
  archived: z.enum(["exclude", "only"]).default("exclude"),
  sort: z.enum(["created", "updated", "priority"]).default("updated"),
  dir: z.enum(["asc", "desc"]).default("desc"),
});
export type QueueFilters = z.infer<typeof QueueFilters>;

export const QueuePage = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

/** `%` and `_` typed into the search box are literal characters, not wildcards. */
function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function whereFor(actor: Actor, f: QueueFilters): SQL | undefined {
  const assignee =
    f.assignee === undefined
      ? undefined
      : f.assignee === "none"
        ? isNull(tickets.assigneeId)
        : eq(tickets.assigneeId, f.assignee === "me" ? actor.id : f.assignee);

  return allOf(
    visibleTo(actor),
    f.scope === "mine" ? involving(actor.id) : undefined,
    f.archived === "only" ? isNotNull(tickets.archivedAt) : notArchived,
    // search_text is lower(subject || ' ' || description) with a trigram index.
    f.q ? ilike(tickets.searchText, `%${escapeLike(f.q.toLowerCase())}%`) : undefined,
    f.status.length ? inArray(tickets.status, f.status) : undefined,
    f.priority.length ? inArray(tickets.priority, f.priority) : undefined,
    f.category.length ? inArray(tickets.category, f.category) : undefined,
    assignee,
  );
}

function orderFor(f: QueueFilters): SQL[] {
  const dir = f.dir === "asc" ? asc : desc;
  const column = { created: tickets.createdAt, updated: tickets.updatedAt, priority: tickets.priority }[f.sort];
  // The enum is declared low → urgent, so DESC puts urgent first. Ties are
  // broken by id so pages never overlap or skip rows.
  return f.sort === "priority" ? [dir(column), desc(tickets.updatedAt), dir(tickets.id)] : [dir(column), dir(tickets.id)];
}

export type QueueItem = Omit<Ticket, "description" | "searchText" | "slaCycle" | "slaElapsedS" | "slaRunningSince" | "slaDueAt"> & {
  assignee: UserRef | null;
  sla: SlaView;
};

const { description: _d, searchText: _s, ...listColumns } = getTableColumns(tickets);

/** Queue-shaped rows (ticket + assignee name + clock) for any condition. Also used by alerts. */
export async function selectQueueItems(
  db: Database,
  where: SQL | undefined,
  order: SQL[],
  now: Date,
  limit: number,
  offset = 0,
): Promise<QueueItem[]> {
  const rows = await db
    .select({ ...listColumns, assigneeName: users.name })
    .from(tickets)
    .leftJoin(users, eq(users.id, tickets.assigneeId))
    .where(where)
    .orderBy(...order)
    .limit(limit)
    .offset(offset);

  return rows.map(({ assigneeName, slaCycle, slaElapsedS, slaRunningSince, slaDueAt, ...t }): QueueItem => {
    const asTicket = { ...t, slaCycle, slaElapsedS, slaRunningSince, slaDueAt } as Ticket;
    return {
      ...t,
      assignee: t.assigneeId === null ? null : { id: t.assigneeId, name: assigneeName ?? "Unknown" },
      sla: slaView(asTicket, now),
    };
  });
}

export async function listQueue(
  db: Database,
  actor: Actor,
  filters: QueueFilters,
  { page, pageSize }: z.infer<typeof QueuePage>,
  now: Date,
) {
  const where = whereFor(actor, filters);
  const [items, [total]] = await Promise.all([
    selectQueueItems(db, where, orderFor(filters), now, pageSize, (page - 1) * pageSize),
    db.select({ n: count() }).from(tickets).where(where),
  ]);
  return { items, total: total?.n ?? 0, page, pageSize };
}

/** Upper bound for one CSV export; the response says when it was cut short. */
export const EXPORT_LIMIT = 5000;

export async function exportQueue(db: Database, actor: Actor, filters: QueueFilters, now: Date) {
  const rows = await selectQueueItems(db, whereFor(actor, filters), orderFor(filters), now, EXPORT_LIMIT + 1);
  return { rows: rows.slice(0, EXPORT_LIMIT), truncated: rows.length > EXPORT_LIMIT };
}

