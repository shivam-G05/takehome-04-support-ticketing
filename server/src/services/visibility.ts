/**
 * The "who can see which tickets" rule as SQL, for list queries. It must say
 * exactly what `can(actor, "view", …)` in domain/permissions.ts says for one
 * ticket; test/routes/queue.test.ts checks the two agree.
 */
import { and, eq, exists, isNull, or, sql, type SQL } from "drizzle-orm";
import { ticketCollaborators, tickets } from "../db/schema.js";
import type { Actor } from "../domain/types.js";

function collaboratesOn(userId: number): SQL {
  return exists(
    sql`(select 1 from ${ticketCollaborators}
         where ${ticketCollaborators.ticketId} = ${tickets.id} and ${ticketCollaborators.userId} = ${userId})`,
  );
}

/** Supervisors see everything; agents see their own, shared and unassigned tickets. */
export function visibleTo(actor: Actor): SQL | undefined {
  if (actor.role === "supervisor") return undefined;
  return or(eq(tickets.assigneeId, actor.id), isNull(tickets.assigneeId), collaboratesOn(actor.id));
}

/** "My tickets": primary assignee or collaborator. */
export function involving(userId: number): SQL {
  return or(eq(tickets.assigneeId, userId), collaboratesOn(userId))!;
}

/** Archived tickets drop out of every default view. */
export const notArchived = isNull(tickets.archivedAt);

export function allOf(...conditions: (SQL | undefined)[]): SQL | undefined {
  return and(...conditions);
}
