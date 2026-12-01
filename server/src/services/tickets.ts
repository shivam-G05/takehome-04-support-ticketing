/**
 * Every change to a ticket goes through one of these functions. Each one runs
 * in a single transaction: lock the ticket, check permission and the rule,
 * update the ticket, append to the timeline. Bulk actions call them once per
 * ticket, so a refusal in bulk is exactly the refusal you'd get on its own.
 */
import { and, eq } from "drizzle-orm";
import { alertAcks, replies, ticketCollaborators, tickets, type Ticket } from "../db/schema.js";
import { afterPriorityChange, afterStatusChange, hasAlert, newClock, slaHealth } from "../domain/sla.js";
import { checkTransition } from "../domain/transitions.js";
import type { Category, Priority, TicketStatus } from "../domain/types.js";
import { HttpError } from "../lib/http-error.js";
import type { Ctx, Database } from "./context.js";
import {
  authorize,
  lockTicket,
  logEvent,
  requireAgent,
  slaColumns,
  slaStateOf,
  type LockedTicket,
} from "./ticket-store.js";

// ---------------------------------------------------------------------------
// Create and edit
// ---------------------------------------------------------------------------

export type NewTicket = {
  subject: string;
  description: string;
  requesterName: string;
  requesterEmail: string;
  priority: Priority;
  category: Category;
  assigneeId?: number | null;
};

export async function createTicket(ctx: Ctx, input: NewTicket): Promise<Ticket> {
  const assigneeId = input.assigneeId ?? null;
  if (ctx.actor.role === "agent" && assigneeId !== null && assigneeId !== ctx.actor.id) {
    throw new HttpError(403, "forbidden", "Agents can only assign a new ticket to themselves.");
  }

  return ctx.db.transaction(async (tx) => {
    if (assigneeId !== null) await requireAgent(tx, assigneeId);

    const [ticket] = await tx
      .insert(tickets)
      .values({
        subject: input.subject,
        description: input.description,
        requesterName: input.requesterName,
        requesterEmail: input.requesterEmail,
        priority: input.priority,
        category: input.category,
        status: "new",
        assigneeId,
        createdById: ctx.actor.id,
        createdAt: ctx.now,
        updatedAt: ctx.now,
        ...slaColumns(newClock(input.priority, ctx.now)),
      })
      .returning();
    if (!ticket) throw new Error("insert returned no row");

    await logEvent(tx, ctx, ticket.id, { type: "created", toValue: "new" });
    if (assigneeId !== null) {
      await logEvent(tx, ctx, ticket.id, { type: "assigned", fromValue: null, toValue: String(assigneeId) });
    }
    return ticket;
  });
}

export type TicketPatch = Partial<Omit<NewTicket, "assigneeId">>;

const EDITABLE_FIELDS = ["subject", "description", "requesterName", "requesterEmail", "priority", "category"] as const;

export async function updateTicket(ctx: Ctx, ticketId: number, patch: TicketPatch): Promise<Ticket> {
  return ctx.db.transaction(async (tx) => {
    const locked = await lockTicket(tx, ticketId);
    authorize(ctx.actor, "edit", locked);
    const { ticket } = locked;

    const changed = EDITABLE_FIELDS.filter((f) => patch[f] !== undefined && patch[f] !== ticket[f]);
    if (changed.length === 0) return ticket;

    const priority = patch.priority ?? ticket.priority;
    const sla = patch.priority ? afterPriorityChange(slaStateOf(ticket), priority) : slaStateOf(ticket);

    const [updated] = await tx
      .update(tickets)
      .set({
        ...Object.fromEntries(changed.map((f) => [f, patch[f]])),
        ...slaColumns(sla),
        updatedAt: ctx.now,
      })
      .where(eq(tickets.id, ticketId))
      .returning();

    // Record which fields changed, with old → new for the short ones. Long text
    // isn't copied into the timeline.
    const meta: Record<string, unknown> = { fields: changed };
    for (const f of ["priority", "category"] as const) {
      if (changed.includes(f)) meta[f] = { from: ticket[f], to: patch[f] };
    }
    await logEvent(tx, ctx, ticketId, { type: "edited", meta });
    return updated!;
  });
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

export async function changeStatus(ctx: Ctx, ticketId: number, to: TicketStatus): Promise<Ticket> {
  return ctx.db.transaction(async (tx) => {
    const locked = await lockTicket(tx, ticketId);
    authorize(ctx.actor, to === "closed" ? "close" : "changeStatus", locked);
    return moveTicket(tx, ctx, locked, to, {});
  });
}

/**
 * The one place a ticket's status changes. Callers have already checked
 * permission; this checks the move itself and keeps the SLA clock in step.
 */
async function moveTicket(
  tx: Database,
  ctx: Ctx,
  { ticket }: LockedTicket,
  to: TicketStatus,
  meta: Record<string, unknown>,
): Promise<Ticket> {
  const check = checkTransition(ticket.status, to, { closedAt: ticket.closedAt, now: ctx.now });
  if (!check.ok) throw new HttpError(409, "invalid_transition", check.reason);

  const sla = afterStatusChange(slaStateOf(ticket), ticket.priority, ticket.status, to, ctx.now);
  const [updated] = await tx
    .update(tickets)
    .set({
      status: to,
      closedAt: to === "closed" ? ctx.now : null,
      ...slaColumns(sla),
      updatedAt: ctx.now,
    })
    .where(eq(tickets.id, ticket.id))
    .returning();

  await logEvent(tx, ctx, ticket.id, {
    type: "status_changed",
    fromValue: ticket.status,
    toValue: to,
    meta: check.reopen ? { ...meta, reopened: true, slaCycle: sla.cycle } : meta,
  });
  return updated!;
}

// ---------------------------------------------------------------------------
// Assignment and collaborators
// ---------------------------------------------------------------------------

/** Supervisor-only: give the ticket to another agent. */
export async function assignTicket(ctx: Ctx, ticketId: number, assigneeId: number): Promise<Ticket> {
  return ctx.db.transaction(async (tx) => {
    const locked = await lockTicket(tx, ticketId);
    authorize(ctx.actor, "assign", locked);
    return setAssignee(tx, ctx, locked, assigneeId);
  });
}

/** Agent picks up an unassigned ticket. */
export async function claimTicket(ctx: Ctx, ticketId: number): Promise<Ticket> {
  return ctx.db.transaction(async (tx) => {
    const locked = await lockTicket(tx, ticketId);
    authorize(ctx.actor, "claim", locked);
    return setAssignee(tx, ctx, locked, ctx.actor.id);
  });
}

async function setAssignee(tx: Database, ctx: Ctx, locked: LockedTicket, assigneeId: number): Promise<Ticket> {
  const { ticket, access } = locked;
  const agent = await requireAgent(tx, assigneeId);
  if (ticket.assigneeId === assigneeId) {
    throw new HttpError(409, "no_change", `Ticket #${ticket.id} is already assigned to ${agent.name}.`);
  }

  // The new assignee stops being a collaborator: one person, one role per ticket.
  if (access.collaboratorIds.includes(assigneeId)) {
    await tx
      .delete(ticketCollaborators)
      .where(and(eq(ticketCollaborators.ticketId, ticket.id), eq(ticketCollaborators.userId, assigneeId)));
    await logEvent(tx, ctx, ticket.id, {
      type: "collaborator_removed",
      fromValue: String(assigneeId),
      meta: { reason: "became_assignee" },
    });
  }

  const [updated] = await tx
    .update(tickets)
    .set({ assigneeId, updatedAt: ctx.now })
    .where(eq(tickets.id, ticket.id))
    .returning();
  await logEvent(tx, ctx, ticket.id, {
    type: "assigned",
    fromValue: ticket.assigneeId === null ? null : String(ticket.assigneeId),
    toValue: String(assigneeId),
  });
  return updated!;
}

export async function addCollaborator(ctx: Ctx, ticketId: number, userId: number): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const locked = await lockTicket(tx, ticketId);
    authorize(ctx.actor, "addCollaborator", locked);
    const agent = await requireAgent(tx, userId);
    if (locked.ticket.assigneeId === userId) {
      throw new HttpError(409, "no_change", `${agent.name} is already the ticket's assignee.`);
    }
    const inserted = await tx
      .insert(ticketCollaborators)
      .values({ ticketId, userId, addedById: ctx.actor.id, addedAt: ctx.now })
      .onConflictDoNothing()
      .returning();
    if (inserted.length === 0) {
      throw new HttpError(409, "no_change", `${agent.name} is already a collaborator.`);
    }
    await tx.update(tickets).set({ updatedAt: ctx.now }).where(eq(tickets.id, ticketId));
    await logEvent(tx, ctx, ticketId, { type: "collaborator_added", toValue: String(userId) });
  });
}

export async function removeCollaborator(ctx: Ctx, ticketId: number, userId: number): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const locked = await lockTicket(tx, ticketId);
    authorize(ctx.actor, "removeCollaborator", locked);
    const deleted = await tx
      .delete(ticketCollaborators)
      .where(and(eq(ticketCollaborators.ticketId, ticketId), eq(ticketCollaborators.userId, userId)))
      .returning();
    if (deleted.length === 0) {
      throw new HttpError(404, "not_found", "That user isn't a collaborator on this ticket.");
    }
    await tx.update(tickets).set({ updatedAt: ctx.now }).where(eq(tickets.id, ticketId));
    await logEvent(tx, ctx, ticketId, { type: "collaborator_removed", fromValue: String(userId) });
  });
}

// ---------------------------------------------------------------------------
// Replies
// ---------------------------------------------------------------------------

export type NewReply = {
  body: string;
  isInternal: boolean;
  /** True when an agent is logging the customer's reply on their behalf. */
  fromCustomer: boolean;
};

/**
 * Adds a reply. A customer reply on a Pending ticket moves it back to Open,
 * which resumes the SLA clock.
 */
export async function addReply(ctx: Ctx, ticketId: number, input: NewReply) {
  if (input.fromCustomer && input.isInternal) {
    throw new HttpError(422, "validation_failed", "A customer's reply can't be an internal note.");
  }
  if (input.body.trim() === "") {
    throw new HttpError(422, "validation_failed", "A reply needs a message.");
  }

  return ctx.db.transaction(async (tx) => {
    const locked = await lockTicket(tx, ticketId);
    authorize(ctx.actor, "reply", locked);

    const [reply] = await tx
      .insert(replies)
      .values({
        ticketId,
        authorType: input.fromCustomer ? "customer" : "agent",
        authorId: ctx.actor.id,
        body: input.body,
        isInternal: input.isInternal,
        createdAt: ctx.now,
      })
      .returning();
    if (!reply) throw new Error("insert returned no row");

    await logEvent(tx, ctx, ticketId, {
      type: "reply_added",
      replyId: reply.id,
      meta: { internal: input.isInternal, fromCustomer: input.fromCustomer },
    });

    if (input.fromCustomer && locked.ticket.status === "pending") {
      await moveTicket(tx, ctx, locked, "open", { trigger: "customer_reply" });
    } else {
      await tx.update(tickets).set({ updatedAt: ctx.now }).where(eq(tickets.id, ticketId));
    }
    return reply;
  });
}

// ---------------------------------------------------------------------------
// Archive
// ---------------------------------------------------------------------------

export async function archiveTicket(ctx: Ctx, ticketId: number): Promise<Ticket> {
  return ctx.db.transaction(async (tx) => {
    const locked = await lockTicket(tx, ticketId);
    authorize(ctx.actor, "archive", locked);
    if (locked.access.archived) throw new HttpError(409, "no_change", "This ticket is already archived.");
    const [updated] = await tx
      .update(tickets)
      .set({ archivedAt: ctx.now, updatedAt: ctx.now })
      .where(eq(tickets.id, ticketId))
      .returning();
    await logEvent(tx, ctx, ticketId, { type: "archived" });
    return updated!;
  });
}

export async function restoreTicket(ctx: Ctx, ticketId: number): Promise<Ticket> {
  return ctx.db.transaction(async (tx) => {
    const locked = await lockTicket(tx, ticketId);
    authorize(ctx.actor, "restore", locked);
    if (!locked.access.archived) throw new HttpError(409, "no_change", "This ticket isn't archived.");
    const [updated] = await tx
      .update(tickets)
      .set({ archivedAt: null, updatedAt: ctx.now })
      .where(eq(tickets.id, ticketId))
      .returning();
    await logEvent(tx, ctx, ticketId, { type: "restored" });
    return updated!;
  });
}

// ---------------------------------------------------------------------------
// SLA alerts
// ---------------------------------------------------------------------------

/**
 * Clears the alert for the ticket's current SLA cycle. Acknowledging twice is
 * harmless. A reopen starts a new cycle, so the alert can come back.
 */
export async function acknowledgeAlert(ctx: Ctx, ticketId: number): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const locked = await lockTicket(tx, ticketId);
    authorize(ctx.actor, "acknowledgeAlert", locked);
    const { ticket } = locked;

    if (!hasAlert(slaHealth(slaStateOf(ticket), ticket.priority, ctx.now))) {
      throw new HttpError(409, "no_active_alert", "This ticket isn't breaching or close to breaching.");
    }
    const inserted = await tx
      .insert(alertAcks)
      .values({ ticketId, slaCycle: ticket.slaCycle, ackedById: ctx.actor.id, ackedAt: ctx.now })
      .onConflictDoNothing()
      .returning();
    if (inserted.length > 0) {
      await logEvent(tx, ctx, ticketId, { type: "alert_acknowledged", meta: { slaCycle: ticket.slaCycle } });
    }
  });
}
