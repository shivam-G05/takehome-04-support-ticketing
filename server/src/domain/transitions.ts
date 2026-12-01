import { STATUS_LABELS, type TicketStatus } from "./types.js";

/** A closed ticket can be reopened for this long after it was closed, never after. */
export const REOPEN_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Every legal move. Anything not listed is refused.
 *
 * - New → Open: someone starts working on it.
 * - Open ⇄ Pending: waiting on the customer, and back when they reply.
 * - Open/Pending → Resolved: the agent thinks it's done.
 * - Resolved → Open: it wasn't done after all (a reopen).
 * - Resolved → Closed: final. Who may do this is a permission, not a lifecycle rule.
 * - Closed → Open: a reopen, only inside REOPEN_WINDOW_MS.
 */
const ALLOWED: Record<TicketStatus, readonly TicketStatus[]> = {
  new: ["open"],
  open: ["pending", "resolved"],
  pending: ["open", "resolved"],
  resolved: ["open", "closed"],
  closed: ["open"],
};

export function allowedTargets(from: TicketStatus): readonly TicketStatus[] {
  return ALLOWED[from];
}

/** Moving a finished ticket back to Open. Starts a fresh SLA cycle. */
export function isReopen(from: TicketStatus, to: TicketStatus): boolean {
  return (from === "resolved" || from === "closed") && to === "open";
}

export type TransitionCheck = { ok: true; reopen: boolean } | { ok: false; reason: string };

export function checkTransition(
  from: TicketStatus,
  to: TicketStatus,
  { closedAt, now }: { closedAt: Date | null; now: Date },
): TransitionCheck {
  const label = (s: TicketStatus) => STATUS_LABELS[s];

  if (from === to) {
    return { ok: false, reason: `The ticket is already ${label(to)}.` };
  }

  if (!ALLOWED[from].includes(to)) {
    if (to === "closed") {
      return { ok: false, reason: `Only Resolved tickets can be closed; this one is ${label(from)}. Resolve it first.` };
    }
    if (from === "closed") {
      return { ok: false, reason: "A Closed ticket can only be reopened (moved back to Open)." };
    }
    const options = ALLOWED[from].map(label).join(" or ");
    return { ok: false, reason: `A ticket can't move from ${label(from)} to ${label(to)}. From ${label(from)} it can move to ${options}.` };
  }

  if (from === "closed") {
    // closedAt is always set on a closed ticket (DB check); be strict if it somehow isn't.
    const closedFor = closedAt ? now.getTime() - closedAt.getTime() : Infinity;
    if (closedFor > REOPEN_WINDOW_MS) {
      const days = REOPEN_WINDOW_MS / (24 * 60 * 60 * 1000);
      const when = closedAt ? ` It was closed on ${closedAt.toISOString().slice(0, 10)}.` : "";
      return { ok: false, reason: `Closed tickets can only be reopened within ${days} days of closing.${when}` };
    }
  }

  return { ok: true, reopen: isReopen(from, to) };
}
