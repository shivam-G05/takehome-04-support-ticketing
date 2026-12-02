/**
 * Dashboard numbers. Scoped like the queue: supervisors get the whole team,
 * agents get the tickets they can see. Archived tickets are left out, as in
 * every default view. Weeks start on Monday, 00:00 UTC.
 */
import { and, asc, eq, gte, sql } from "drizzle-orm";
import { ticketEvents, tickets, users } from "../db/schema.js";
import { STATUSES, type Actor, type TicketStatus } from "../domain/types.js";
import { alerting, breaching } from "./alerts.js";
import type { Database } from "./context.js";
import { allOf, notArchived, visibleTo } from "./visibility.js";

export const CHART_WEEKS = 8;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Monday 00:00 UTC of the week containing `date`. */
export function weekStart(date: Date): Date {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const daysSinceMonday = (d.getUTCDay() + 6) % 7;
  return new Date(d.getTime() - daysSinceMonday * DAY_MS);
}

const n = (expr: ReturnType<typeof sql>) => sql<number>`${expr}`.mapWith(Number);
const countWhere = (condition: ReturnType<typeof sql>) => n(sql`count(*) filter (where ${condition})`);
const isActive = sql`${tickets.status} in ('new', 'open')`;

export async function getDashboard(db: Database, actor: Actor, now: Date) {
  const scope = allOf(visibleTo(actor), notArchived);
  const thisWeek = weekStart(now);
  const firstWeek = new Date(thisWeek.getTime() - (CHART_WEEKS - 1) * 7 * DAY_MS);

  const [headline] = await db
    .select({
      open: countWhere(isActive),
      pending: countWhere(sql`${tickets.status} = 'pending'`),
      breaching: countWhere(breaching(now)),
      atRisk: countWhere(sql`${alerting(now)} and not (${breaching(now)})`),
    })
    .from(tickets)
    .where(scope);

  const statusRows = await db
    .select({ status: tickets.status, count: n(sql`count(*)`) })
    .from(tickets)
    .where(scope)
    .groupBy(tickets.status);
  const byStatus = STATUSES.map((status: TicketStatus) => ({
    status,
    count: statusRows.find((r) => r.status === status)?.count ?? 0,
  }));

  // Tickets resolved per week: a ticket counts once per week it was resolved in,
  // even if it was later reopened (the resolution still happened).
  const weekly = await db
    .select({
      week: sql<string>`to_char(date_trunc('week', ${ticketEvents.createdAt} at time zone 'UTC'), 'YYYY-MM-DD')`,
      count: n(sql`count(distinct ${ticketEvents.ticketId})`),
    })
    .from(ticketEvents)
    .innerJoin(tickets, eq(tickets.id, ticketEvents.ticketId))
    .where(
      and(
        scope,
        eq(ticketEvents.type, "status_changed"),
        eq(ticketEvents.toValue, "resolved"),
        gte(ticketEvents.createdAt, firstWeek),
      ),
    )
    .groupBy(sql`1`);
  const resolvedPerWeek = Array.from({ length: CHART_WEEKS }, (_, i) => {
    const week = new Date(firstWeek.getTime() + i * 7 * DAY_MS).toISOString().slice(0, 10);
    return { week, count: weekly.find((w) => w.week === week)?.count ?? 0 };
  });

  // Per agent: what each person is carrying right now.
  const agentRows = await db
    .select({
      id: users.id,
      name: users.name,
      active: countWhere(isActive),
      pending: countWhere(sql`${tickets.status} = 'pending'`),
      resolved: countWhere(sql`${tickets.status} = 'resolved'`),
      breaching: countWhere(breaching(now)),
    })
    .from(users)
    .leftJoin(tickets, and(eq(tickets.assigneeId, users.id), scope))
    .where(eq(users.role, "agent"))
    .groupBy(users.id, users.name)
    .orderBy(asc(users.name));
  const [unassigned] = await db
    .select({ active: countWhere(isActive), pending: countWhere(sql`${tickets.status} = 'pending'`), breaching: countWhere(breaching(now)) })
    .from(tickets)
    .where(allOf(scope, sql`${tickets.assigneeId} is null`));

  return {
    generatedAt: now,
    headline: {
      open: headline?.open ?? 0,
      pending: headline?.pending ?? 0,
      resolvedThisWeek: resolvedPerWeek.at(-1)?.count ?? 0,
      breaching: headline?.breaching ?? 0,
      atRisk: headline?.atRisk ?? 0,
    },
    byStatus,
    // An agent only sees their own slice; a row of zeros for a colleague would be misleading.
    byAgent: actor.role === "supervisor" ? agentRows : agentRows.filter((r) => r.active + r.pending + r.resolved > 0),
    unassigned: unassigned ?? { active: 0, pending: 0, breaching: 0 },
    resolvedPerWeek,
  };
}
