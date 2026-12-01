/**
 * The vocabulary of the domain. The database enums are generated from these
 * lists (see db/schema.ts), so the two can't drift apart.
 */

export const ROLES = ["agent", "supervisor"] as const;
export type Role = (typeof ROLES)[number];

export const STATUSES = ["new", "open", "pending", "resolved", "closed"] as const;
export type TicketStatus = (typeof STATUSES)[number];

/** Declared lowest → highest, so ORDER BY priority DESC puts urgent first. */
export const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const CATEGORIES = ["bug", "billing", "how_to", "account", "other"] as const;
export type Category = (typeof CATEGORIES)[number];

export const STATUS_LABELS: Record<TicketStatus, string> = {
  new: "New",
  open: "Open",
  pending: "Pending",
  resolved: "Resolved",
  closed: "Closed",
};

/** Who is acting. Matches the shape of the signed-in user. */
export type Actor = { id: number; role: Role };

/** A refusal always carries a sentence a person can read. */
export type Check = { ok: true } | { ok: false; reason: string };
