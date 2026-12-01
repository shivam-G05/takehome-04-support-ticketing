/**
 * Building blocks shared by the ticket services: locking a ticket, checking
 * permission, mapping the SLA columns, and writing timeline events.
 */
import { eq } from "drizzle-orm";
import { ticketCollaborators, ticketEvents, tickets, users, type Ticket } from "../db/schema.js";
import { can, type Action, type TicketAccess } from "../domain/permissions.js";
import type { SlaState } from "../domain/sla.js";
import type { Actor } from "../domain/types.js";
import { HttpError } from "../lib/http-error.js";
import type { Ctx, Database } from "./context.js";

export type LockedTicket = { ticket: Ticket; access: TicketAccess };

/**
 * Loads a ticket with `SELECT … FOR UPDATE`, so two people acting on the same
 * ticket at once are serialised and the second one sees the first one's result.
 * Must be called inside a transaction.
 */
export async function lockTicket(tx: Database, ticketId: number): Promise<LockedTicket> {
  const [ticket] = await tx.select().from(tickets).where(eq(tickets.id, ticketId)).for("update");
  if (!ticket) throw ticketNotFound(ticketId);
  const rows = await tx
    .select({ userId: ticketCollaborators.userId })
    .from(ticketCollaborators)
    .where(eq(ticketCollaborators.ticketId, ticketId));
  return {
    ticket,
    access: {
      assigneeId: ticket.assigneeId,
      collaboratorIds: rows.map((r) => r.userId),
      archived: ticket.archivedAt !== null,
    },
  };
}

/**
 * Throws unless the actor may do `action`. A ticket the actor isn't allowed to
 * see is reported as not found, so its existence doesn't leak.
 */
export function authorize(actor: Actor, action: Action, locked: LockedTicket): void {
  if (!can(actor, "view", locked.access).ok) throw ticketNotFound(locked.ticket.id);
  const check = can(actor, action, locked.access);
  if (!check.ok) throw new HttpError(403, "forbidden", check.reason);
}

export function ticketNotFound(ticketId: number): HttpError {
  return new HttpError(404, "not_found", `Ticket #${ticketId} was not found.`);
}

/** Tickets can only be assigned to (or shared with) agents. */
export async function requireAgent(tx: Database, userId: number): Promise<{ id: number; name: string }> {
  const [user] = await tx
    .select({ id: users.id, name: users.name, role: users.role })
    .from(users)
    .where(eq(users.id, userId));
  if (!user) throw new HttpError(422, "unknown_user", `There is no user with id ${userId}.`);
  if (user.role !== "agent") {
    throw new HttpError(422, "not_an_agent", `${user.name} is a supervisor; tickets can only go to agents.`);
  }
  return { id: user.id, name: user.name };
}

export function slaStateOf(ticket: Ticket): SlaState {
  return {
    cycle: ticket.slaCycle,
    elapsedS: ticket.slaElapsedS,
    runningSince: ticket.slaRunningSince,
    dueAt: ticket.slaDueAt,
  };
}

export function slaColumns(state: SlaState) {
  return {
    slaCycle: state.cycle,
    slaElapsedS: state.elapsedS,
    slaRunningSince: state.runningSince,
    slaDueAt: state.dueAt,
  };
}

type EventInput = Omit<typeof ticketEvents.$inferInsert, "id" | "ticketId" | "actorId" | "createdAt">;

/** Appends one row to the ticket's timeline, stamped with the actor and `now`. */
export async function logEvent(tx: Database, ctx: Ctx, ticketId: number, event: EventInput): Promise<void> {
  await tx.insert(ticketEvents).values({ ...event, ticketId, actorId: ctx.actor.id, createdAt: ctx.now });
}
