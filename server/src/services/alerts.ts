/**
 * SLA alerts: live tickets whose running clock is breached or in its last
 * quarter, minus those acknowledged for their current SLA cycle.
 *
 * Nothing is stored or scheduled: the alert list is a query over the due
 * time kept on each ticket. A reopen bumps sla_cycle, so an old
 * acknowledgement stops matching and the alert can come back by itself.
 */
import { and, asc, count, inArray, isNotNull, sql, type SQL } from "drizzle-orm";
import { ticketCollaborators, tickets } from "../db/schema.js";
import { can } from "../domain/permissions.js";
import { AT_RISK_FRACTION, TARGET_S } from "../domain/sla.js";
import { PRIORITIES, type Actor } from "../domain/types.js";
import type { Database } from "./context.js";
import { selectQueueItems, type QueueItem } from "./queue.js";
import { allOf, notArchived, visibleTo } from "./visibility.js";

const at = (now: Date) => sql`${now.toISOString()}::timestamptz`;

/**
 * Seconds before the due time at which a ticket becomes "at risk", per
 * priority. Generated from TARGET_S so this SQL and domain/sla.ts can't
 * disagree. The values are constants from code, not input, hence sql.raw.
 */
const atRiskWindowS = sql`(case ${tickets.priority} ${sql.raw(
  PRIORITIES.map((p) => `when '${p}' then ${TARGET_S[p] * AT_RISK_FRACTION}`).join(" "),
)} end)`;

/** Breached now. A stopped clock (due_at null) never counts. */
export function breaching(now: Date): SQL {
  return sql`${tickets.slaDueAt} <= ${at(now)}`;
}

/** Breached, or inside the at-risk window of its priority. */
export function alerting(now: Date): SQL {
  return and(isNotNull(tickets.slaDueAt), sql`${tickets.slaDueAt} <= ${at(now)} + ${atRiskWindowS} * interval '1 second'`)!;
}

/** No acknowledgement for the ticket's *current* SLA cycle. */
const notAcknowledged = sql`not exists (
  select 1 from alert_acks a where a.ticket_id = ${tickets.id} and a.sla_cycle = ${tickets.slaCycle}
)`;

function alertWhere(actor: Actor, now: Date): SQL | undefined {
  return allOf(visibleTo(actor), notArchived, alerting(now), notAcknowledged);
}

export type AlertItem = QueueItem & { canAcknowledge: boolean };

/** Most urgent first: the earliest due time is the one that breached longest ago. */
export async function listAlerts(db: Database, actor: Actor, now: Date): Promise<AlertItem[]> {
  const items = await selectQueueItems(db, alertWhere(actor, now), [asc(tickets.slaDueAt), asc(tickets.id)], now, 200);
  if (items.length === 0) return [];

  const collaborators = await db
    .select({ ticketId: ticketCollaborators.ticketId, userId: ticketCollaborators.userId })
    .from(ticketCollaborators)
    .where(inArray(ticketCollaborators.ticketId, items.map((i) => i.id)));

  return items.map((item) => ({
    ...item,
    canAcknowledge: can(actor, "acknowledgeAlert", {
      assigneeId: item.assigneeId,
      collaboratorIds: collaborators.filter((c) => c.ticketId === item.id).map((c) => c.userId),
      archived: false,
    }).ok,
  }));
}

/** For the nav badge, polled by every open browser: a single indexed count. */
export async function countAlerts(db: Database, actor: Actor, now: Date): Promise<number> {
  const [row] = await db.select({ n: count() }).from(tickets).where(alertWhere(actor, now));
  return row?.n ?? 0;
}
