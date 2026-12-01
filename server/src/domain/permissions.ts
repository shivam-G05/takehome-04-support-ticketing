import type { Actor, Check } from "./types.js";

/** What the permission rules need to know about a ticket. */
export type TicketAccess = {
  assigneeId: number | null;
  collaboratorIds: readonly number[];
  archived: boolean;
};

export const ACTIONS = [
  "view",
  "edit",
  "changeStatus",
  "close",
  "reply",
  "assign",
  "claim",
  "addCollaborator",
  "removeCollaborator",
  "archive",
  "restore",
  "acknowledgeAlert",
] as const;
export type Action = (typeof ACTIONS)[number];

const OK: Check = { ok: true };
const no = (reason: string): Check => ({ ok: false, reason });

/** Actions still allowed on an archived ticket. Everything else needs a restore first. */
const ALLOWED_WHEN_ARCHIVED: readonly Action[] = ["view", "archive", "restore"];

/**
 * The single source of truth for who may do what. Routes, bulk actions and the
 * `permissions` object sent to the client all ask this function.
 *
 * Supervisors may do anything except claim. Agents may act on tickets where
 * they are the primary assignee or a collaborator, may see and claim unassigned
 * tickets, and may never reassign or close.
 */
export function can(actor: Actor, action: Action, ticket: TicketAccess): Check {
  const isAssignee = ticket.assigneeId === actor.id;
  const isCollaborator = ticket.collaboratorIds.includes(actor.id);
  const isParticipant = isAssignee || isCollaborator;
  const isSupervisor = actor.role === "supervisor";

  if (action === "view") {
    return isSupervisor || isParticipant || ticket.assigneeId === null
      ? OK
      : no("You can only see tickets you're assigned to or collaborating on.");
  }

  if (ticket.archived && !ALLOWED_WHEN_ARCHIVED.includes(action)) {
    return no("This ticket is archived. Restore it first.");
  }

  if (action === "claim") {
    if (isSupervisor) return no("Supervisors assign tickets with Reassign rather than claiming them.");
    return ticket.assigneeId === null
      ? OK
      : no("This ticket already has an assignee. Ask a supervisor to reassign it.");
  }

  if (isSupervisor) return OK;

  switch (action) {
    case "assign":
      return no("Only supervisors can reassign tickets.");
    case "close":
      return no("Only supervisors can close tickets.");
    case "removeCollaborator":
      return isAssignee ? OK : no("Only the ticket's assignee or a supervisor can remove collaborators.");
    case "acknowledgeAlert":
      return isAssignee ? OK : no("Only the ticket's assignee or a supervisor can acknowledge its alert.");
    case "edit":
    case "changeStatus":
    case "reply":
    case "addCollaborator":
    case "archive":
    case "restore":
      return isParticipant ? OK : no("You can only change tickets you're assigned to or collaborating on.");
  }
}

/** The same rules, flattened for the client so it can show or hide buttons. */
export function permissionsFor(actor: Actor, ticket: TicketAccess): Record<Action, boolean> {
  return Object.fromEntries(ACTIONS.map((a) => [a, can(actor, a, ticket).ok])) as Record<Action, boolean>;
}
