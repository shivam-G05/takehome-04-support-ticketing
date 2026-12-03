/**
 * Breach emails: once a ticket has been past its response target for an hour,
 * email the people responsible. Sent once per ticket per SLA cycle.
 *
 * Two small jobs, run by the pg-boss queue (see queue/queue.ts):
 *
 * 1. sweepBreaches runs every few minutes. It finds tickets that breached at
 *    least an hour ago (the same stored-due-time comparison the alerts use,
 *    shifted back by an hour) and puts one "send this email" job per ticket on
 *    the queue.
 * 2. sendBreachEmail handles one of those jobs. It looks at the ticket again,
 *    because it may have been resolved since the sweep, then claims the breach
 *    and sends the email. If sending fails it releases the claim and throws,
 *    which tells the queue to retry later with a growing delay.
 *
 * Both take their dependencies as arguments, so the tests run them against the
 * in-memory database with a fake mailer and a fake queue.
 */
import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import { slaNotifications, tickets, users } from "../db/schema.js";
import type { Mailer } from "../lib/mailer.js";
import type { Database } from "./context.js";
import { notArchived } from "./visibility.js";

/** How long a ticket must have been breaching before anyone is emailed. */
export const EMAIL_AFTER_BREACH_MS = 60 * 60 * 1000;

/** Most tickets queued per sweep, so one sweep can't flood the queue. The next sweep picks up the rest. */
const SWEEP_BATCH = 100;

/** What one email job carries. The cycle makes the job mean "this breach", not "this ticket". */
export type BreachEmailJob = { ticketId: number; slaCycle: number };

export type SweepResult = { queued: BreachEmailJob[] };

/** True when the ticket's clock breached at least an hour before `now`. */
const breachedForAnHour = (cutoff: Date) => sql`${tickets.slaDueAt} <= ${cutoff.toISOString()}::timestamptz`;

const notYetEmailed = sql`not exists (
  select 1 from sla_notifications n where n.ticket_id = ${tickets.id} and n.sla_cycle = ${tickets.slaCycle}
)`;

export async function sweepBreaches(
  db: Database,
  enqueue: (job: BreachEmailJob) => Promise<void>,
  now: Date,
): Promise<SweepResult> {
  const cutoff = new Date(now.getTime() - EMAIL_AFTER_BREACH_MS);

  const due = await db
    .select({ ticketId: tickets.id, slaCycle: tickets.slaCycle })
    .from(tickets)
    .where(
      and(
        notArchived,
        // A paused or stopped clock has no due time, so Pending and Resolved never match.
        isNotNull(tickets.slaDueAt),
        breachedForAnHour(cutoff),
        notYetEmailed,
      ),
    )
    .orderBy(asc(tickets.slaDueAt), asc(tickets.id))
    .limit(SWEEP_BATCH);

  for (const job of due) await enqueue(job);
  return { queued: due };
}

export type SendOutcome =
  | { status: "sent"; to: string[] }
  | { status: "skipped"; reason: "no longer breaching" | "already emailed" | "nobody to email" };

export async function sendBreachEmail(
  db: Database,
  mailer: Mailer,
  job: BreachEmailJob,
  now: Date,
  appUrl?: string,
): Promise<SendOutcome> {
  const cutoff = new Date(now.getTime() - EMAIL_AFTER_BREACH_MS);

  // Look again: the ticket may have been resolved, paused, archived or reopened since the sweep.
  const [t] = await db
    .select({
      id: tickets.id,
      subject: tickets.subject,
      priority: tickets.priority,
      status: tickets.status,
      slaDueAt: tickets.slaDueAt,
      assigneeEmail: users.email,
    })
    .from(tickets)
    .leftJoin(users, eq(users.id, tickets.assigneeId))
    .where(
      and(eq(tickets.id, job.ticketId), eq(tickets.slaCycle, job.slaCycle), notArchived, isNotNull(tickets.slaDueAt), breachedForAnHour(cutoff)),
    );
  if (!t || !t.slaDueAt) return { status: "skipped", reason: "no longer breaching" };

  // Unassigned tickets go to the supervisors, since nobody else owns them.
  const to = t.assigneeEmail
    ? [t.assigneeEmail]
    : (await db.select({ email: users.email }).from(users).where(eq(users.role, "supervisor"))).map((u) => u.email);
  if (to.length === 0) return { status: "skipped", reason: "nobody to email" };

  // Claim the breach first. If another run got here already the insert does nothing and we stop.
  const claimed = await db
    .insert(slaNotifications)
    .values({ ticketId: job.ticketId, slaCycle: job.slaCycle, recipients: to.join(", "), sentAt: now })
    .onConflictDoNothing()
    .returning({ ticketId: slaNotifications.ticketId });
  if (claimed.length === 0) return { status: "skipped", reason: "already emailed" };

  const overdueMin = Math.round((now.getTime() - t.slaDueAt.getTime()) / 60_000);
  const link = appUrl ? `${appUrl.replace(/\/$/, "")}/tickets/${t.id}` : `ticket #${t.id}`;
  try {
    await mailer.send({
      to,
      subject: `SLA breached: #${t.id} ${t.subject}`,
      text: [
        `Ticket #${t.id} "${t.subject}" (${t.priority} priority, ${t.status}) is past its response target.`,
        `It breached ${overdueMin} minutes ago and still has no response.`,
        ``,
        `Open it: ${link}`,
      ].join("\n"),
    });
  } catch (e) {
    // Release the claim and let the queue retry.
    await db
      .delete(slaNotifications)
      .where(and(eq(slaNotifications.ticketId, job.ticketId), eq(slaNotifications.slaCycle, job.slaCycle)));
    throw e;
  }
  return { status: "sent", to };
}
