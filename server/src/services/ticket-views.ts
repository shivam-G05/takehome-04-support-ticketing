/**
 * Read models for one ticket: the detail page, its replies and its timeline.
 * The write side lives in tickets.ts; nothing here changes data.
 */
import { and, asc, eq, inArray } from "drizzle-orm";
import { alertAcks, replies, slaNotifications, ticketCollaborators, ticketEvents, tickets, users, type Ticket } from "../db/schema.js";
import { can, permissionsFor, type Action, type TicketAccess } from "../domain/permissions.js";
import { elapsedSeconds, slaHealth, TARGET_S, type SlaHealth } from "../domain/sla.js";
import { allowedTargets, checkTransition, REOPEN_WINDOW_MS } from "../domain/transitions.js";
import type { Actor, TicketStatus } from "../domain/types.js";
import type { Ctx, Database } from "./context.js";
import { slaStateOf, ticketNotFound } from "./ticket-store.js";

export type UserRef = { id: number; name: string };

export type SlaView = {
  health: SlaHealth;
  dueAt: Date | null;
  cycle: number;
  elapsedS: number;
  targetS: number;
};

export function slaView(ticket: Ticket, now: Date): SlaView {
  const state = slaStateOf(ticket);
  return {
    health: slaHealth(state, ticket.priority, now),
    dueAt: ticket.slaDueAt,
    cycle: ticket.slaCycle,
    elapsedS: elapsedSeconds(state, now),
    targetS: TARGET_S[ticket.priority],
  };
}

export type TicketDetail = Omit<Ticket, "searchText" | "slaCycle" | "slaElapsedS" | "slaRunningSince" | "slaDueAt"> & {
  assignee: UserRef | null;
  createdBy: UserRef;
  collaborators: UserRef[];
  sla: SlaView & { acknowledged: boolean };
  /** The breach email sent for the current SLA cycle, if one has gone out. */
  breachEmail: { sentAt: Date; recipients: string[] } | null;
  /** Statuses the ticket may legally move to right now (the lifecycle rule only, not permissions). */
  allowedStatuses: TicketStatus[];
  /** For a closed ticket: the last moment it can be reopened. */
  reopenUntil: Date | null;
  permissions: Record<Action, boolean>;
};

/**
 * Loads a ticket the actor is allowed to see, or throws 404 — the same answer
 * as for a ticket that doesn't exist, so existence doesn't leak.
 */
async function loadVisible(db: Database, actor: Actor, ticketId: number) {
  const [ticket] = await db.select().from(tickets).where(eq(tickets.id, ticketId));
  if (!ticket) throw ticketNotFound(ticketId);
  const collaborators = await db
    .select({ id: users.id, name: users.name })
    .from(ticketCollaborators)
    .innerJoin(users, eq(users.id, ticketCollaborators.userId))
    .where(eq(ticketCollaborators.ticketId, ticketId))
    .orderBy(asc(users.name));
  const access: TicketAccess = {
    assigneeId: ticket.assigneeId,
    collaboratorIds: collaborators.map((c) => c.id),
    archived: ticket.archivedAt !== null,
  };
  if (!can(actor, "view", access).ok) throw ticketNotFound(ticketId);
  return { ticket, collaborators, access };
}

async function userRefs(db: Database, ids: (number | null)[]): Promise<Map<number, UserRef>> {
  const wanted = [...new Set(ids.filter((id): id is number => id !== null))];
  if (wanted.length === 0) return new Map();
  const rows = await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, wanted));
  return new Map(rows.map((u) => [u.id, u]));
}

export async function getTicketDetail({ db, actor, now }: Ctx, ticketId: number): Promise<TicketDetail> {
  const { ticket, collaborators, access } = await loadVisible(db, actor, ticketId);
  const refs = await userRefs(db, [ticket.assigneeId, ticket.createdById]);
  const [ack] = await db
    .select({ cycle: alertAcks.slaCycle })
    .from(alertAcks)
    .where(and(eq(alertAcks.ticketId, ticketId), eq(alertAcks.slaCycle, ticket.slaCycle)));

  const [emailed] = await db
    .select({ sentAt: slaNotifications.sentAt, recipients: slaNotifications.recipients })
    .from(slaNotifications)
    .where(and(eq(slaNotifications.ticketId, ticketId), eq(slaNotifications.slaCycle, ticket.slaCycle)));

  const { searchText: _s, slaCycle: _c, slaElapsedS: _e, slaRunningSince: _r, slaDueAt: _d, ...fields } = ticket;
  return {
    ...fields,
    assignee: ticket.assigneeId === null ? null : (refs.get(ticket.assigneeId) ?? null),
    createdBy: refs.get(ticket.createdById) ?? { id: ticket.createdById, name: "Unknown" },
    collaborators,
    sla: { ...slaView(ticket, now), acknowledged: ack !== undefined },
    breachEmail: emailed ? { sentAt: emailed.sentAt, recipients: emailed.recipients.split(", ") } : null,
    allowedStatuses: allowedTargets(ticket.status).filter(
      (to) => checkTransition(ticket.status, to, { closedAt: ticket.closedAt, now }).ok,
    ),
    reopenUntil: ticket.closedAt ? new Date(ticket.closedAt.getTime() + REOPEN_WINDOW_MS) : null,
    permissions: permissionsFor(actor, access),
  };
}

export type ReplyView = {
  id: number;
  body: string;
  isInternal: boolean;
  authorType: "agent" | "customer";
  author: UserRef;
  createdAt: Date;
};

/** All replies on a ticket, oldest first. */
export async function getReplies({ db, actor }: Ctx, ticketId: number): Promise<ReplyView[]> {
  await loadVisible(db, actor, ticketId);
  const rows = await db
    .select({
      id: replies.id,
      body: replies.body,
      isInternal: replies.isInternal,
      authorType: replies.authorType,
      authorId: users.id,
      authorName: users.name,
      createdAt: replies.createdAt,
    })
    .from(replies)
    .innerJoin(users, eq(users.id, replies.authorId))
    .where(eq(replies.ticketId, ticketId))
    .orderBy(asc(replies.createdAt), asc(replies.id));
  return rows.map(({ authorId, authorName, ...r }) => ({ ...r, author: { id: authorId, name: authorName } }));
}

export type TimelineEntry = {
  id: number;
  type: (typeof ticketEvents.$inferSelect)["type"];
  createdAt: Date;
  actor: UserRef;
  from: string | null;
  to: string | null;
  /** For assignment and collaborator events, the people behind the ids in from/to. */
  fromUser: UserRef | null;
  toUser: UserRef | null;
  reply: { id: number; body: string; isInternal: boolean; authorType: "agent" | "customer" } | null;
  meta: Record<string, unknown>;
};

const USER_VALUED_EVENTS = new Set(["assigned", "collaborator_added", "collaborator_removed"]);

/** The ticket's full history, oldest first. Read-only by construction: the table refuses UPDATE/DELETE. */
export async function getTimeline({ db, actor }: Ctx, ticketId: number): Promise<TimelineEntry[]> {
  await loadVisible(db, actor, ticketId);
  const rows = await db
    .select({
      event: ticketEvents,
      reply: { id: replies.id, body: replies.body, isInternal: replies.isInternal, authorType: replies.authorType },
    })
    .from(ticketEvents)
    .leftJoin(replies, eq(replies.id, ticketEvents.replyId))
    .where(eq(ticketEvents.ticketId, ticketId))
    .orderBy(asc(ticketEvents.createdAt), asc(ticketEvents.id));

  const ids: (number | null)[] = [];
  for (const { event } of rows) {
    ids.push(event.actorId);
    if (USER_VALUED_EVENTS.has(event.type)) ids.push(toId(event.fromValue), toId(event.toValue));
  }
  const refs = await userRefs(db, ids);
  const ref = (id: number | null) => (id === null ? null : (refs.get(id) ?? { id, name: `User #${id}` }));

  return rows.map(({ event, reply }) => {
    const userValued = USER_VALUED_EVENTS.has(event.type);
    return {
      id: event.id,
      type: event.type,
      createdAt: event.createdAt,
      actor: ref(event.actorId)!,
      from: event.fromValue,
      to: event.toValue,
      fromUser: userValued ? ref(toId(event.fromValue)) : null,
      toUser: userValued ? ref(toId(event.toValue)) : null,
      reply: reply?.id ? reply : null,
      meta: event.meta,
    };
  });
}

function toId(value: string | null): number | null {
  return value === null ? null : Number(value);
}
