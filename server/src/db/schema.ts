import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { CATEGORIES, PRIORITIES, ROLES, STATUSES, type Role } from "../domain/types.js";

const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

// ---------------------------------------------------------------------------
// Enums (values come from domain/types.ts)
// ---------------------------------------------------------------------------

export const userRole = pgEnum("user_role", ROLES);
export const ticketStatus = pgEnum("ticket_status", STATUSES);
export const ticketPriority = pgEnum("ticket_priority", PRIORITIES);
export const ticketCategory = pgEnum("ticket_category", CATEGORIES);
export const replyAuthorType = pgEnum("reply_author_type", ["agent", "customer"]);
export const eventType = pgEnum("event_type", [
  "created",
  "edited",
  "status_changed",
  "assigned",
  "collaborator_added",
  "collaborator_removed",
  "reply_added",
  "archived",
  "restored",
  "alert_acknowledged",
]);

// ---------------------------------------------------------------------------
// Users and sessions
// ---------------------------------------------------------------------------

export const users = pgTable(
  "users",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    email: text("email").notNull().unique(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: userRole("role").notNull(),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
    // Wrong passwords since the last good login or lockout. Reaching the limit locks the account for a while.
    failedLogins: integer("failed_logins").notNull().default(0),
    lockedUntil: timestamptz("locked_until"),
  },
  (t) => [
    check("users_failed_logins_valid", sql`${t.failedLogins} >= 0`),
    // Emails are compared case-insensitively by always storing them lowercase.
    check("users_email_lowercase", sql`${t.email} = lower(${t.email})`),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    // sha256 of the cookie token: a leaked sessions table can't be replayed as cookies.
    id: text("id").primaryKey(),
    // Sessions aren't history, so they go with the user.
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamptz("expires_at").notNull(),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [index("sessions_user_id_idx").on(t.userId)],
);

// ---------------------------------------------------------------------------
// Tickets
// ---------------------------------------------------------------------------

/**
 * Every foreign key below uses ON DELETE RESTRICT: anything that has history
 * can't disappear. Tickets are archived, never deleted.
 */
export const tickets = pgTable(
  "tickets",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    subject: text("subject").notNull(),
    description: text("description").notNull(),
    requesterName: text("requester_name").notNull(),
    requesterEmail: text("requester_email").notNull(),
    priority: ticketPriority("priority").notNull().default("normal"),
    category: ticketCategory("category").notNull(),
    status: ticketStatus("status").notNull().default("new"),
    assigneeId: integer("assignee_id").references(() => users.id, { onDelete: "restrict" }),
    createdById: integer("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
    archivedAt: timestamptz("archived_at"),
    closedAt: timestamptz("closed_at"),

    // The response clock (see domain/sla.ts). Denormalised on purpose so
    // "breaching" is one indexed comparison instead of a replay of the history.
    slaCycle: integer("sla_cycle").notNull().default(1),
    slaElapsedS: integer("sla_elapsed_s").notNull().default(0),
    slaRunningSince: timestamptz("sla_running_since"),
    slaDueAt: timestamptz("sla_due_at"),

    searchText: text("search_text").generatedAlwaysAs(sql`lower(subject || ' ' || description)`),
  },
  (t) => [
    check("tickets_subject_length", sql`char_length(${t.subject}) between 1 and 200`),
    check("tickets_closed_at_matches_status", sql`(${t.status} = 'closed') = (${t.closedAt} is not null)`),
    check("tickets_sla_clock_consistent", sql`(${t.slaRunningSince} is null) = (${t.slaDueAt} is null)`),
    check("tickets_sla_counters_valid", sql`${t.slaCycle} >= 1 and ${t.slaElapsedS} >= 0`),
    index("tickets_status_idx").on(t.status),
    index("tickets_assignee_idx").on(t.assigneeId),
    index("tickets_created_at_idx").on(t.createdAt),
    index("tickets_updated_at_idx").on(t.updatedAt),
    index("tickets_search_trgm_idx").using("gin", t.searchText.op("gin_trgm_ops")),
    // Only live tickets with a running clock can raise an alert.
    index("tickets_sla_due_idx").on(t.slaDueAt).where(sql`archived_at is null and sla_due_at is not null`),
  ],
);

/** Many-to-many: tickets ↔ agents who help on them besides the primary assignee. */
export const ticketCollaborators = pgTable(
  "ticket_collaborators",
  {
    ticketId: integer("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "restrict" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    addedById: integer("added_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    addedAt: timestamptz("added_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.ticketId, t.userId] }),
    // "My tickets" looks collaborators up by user.
    index("ticket_collaborators_user_idx").on(t.userId),
  ],
);

/** Append-only (trigger in migration 0003). */
export const replies = pgTable(
  "replies",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    ticketId: integer("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "restrict" }),
    // "customer" means an agent logged the customer's reply on their behalf;
    // authorId is always the agent who wrote or logged it.
    authorType: replyAuthorType("author_type").notNull(),
    authorId: integer("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    body: text("body").notNull(),
    isInternal: boolean("is_internal").notNull().default(false),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    check("replies_body_not_blank", sql`char_length(trim(${t.body})) > 0`),
    check("replies_customer_not_internal", sql`not (${t.authorType} = 'customer' and ${t.isInternal})`),
    index("replies_ticket_created_idx").on(t.ticketId, t.createdAt),
  ],
);

/** The ticket timeline. Append-only (trigger in migration 0003). */
export const ticketEvents = pgTable(
  "ticket_events",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    ticketId: integer("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "restrict" }),
    actorId: integer("actor_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    type: eventType("type").notNull(),
    // Old and new value: a status for status_changed, a user id for assigned
    // and collaborator events.
    fromValue: text("from_value"),
    toValue: text("to_value"),
    replyId: integer("reply_id").references(() => replies.id, { onDelete: "restrict" }),
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("ticket_events_ticket_created_idx").on(t.ticketId, t.createdAt),
    // Dashboard: "resolved per week" scans status_changed → resolved by date.
    index("ticket_events_type_to_created_idx").on(t.type, t.toValue, t.createdAt),
  ],
);

/**
 * One acknowledgement per ticket per SLA cycle. A reopen bumps the cycle, so an
 * old acknowledgement stops matching and the alert can come back on its own.
 */
export const alertAcks = pgTable(
  "alert_acks",
  {
    ticketId: integer("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "restrict" }),
    slaCycle: integer("sla_cycle").notNull(),
    ackedById: integer("acked_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    ackedAt: timestamptz("acked_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.ticketId, t.slaCycle] })],
);

/**
 * One breach email per ticket per SLA cycle. The row is written before the
 * email goes out (and removed again if sending fails), so two overlapping
 * checks can't both email about the same breach. A reopen bumps the cycle,
 * so a ticket that breaches again gets a new email.
 */
export const slaNotifications = pgTable(
  "sla_notifications",
  {
    ticketId: integer("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "restrict" }),
    slaCycle: integer("sla_cycle").notNull(),
    recipients: text("recipients").notNull(),
    sentAt: timestamptz("sent_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.ticketId, t.slaCycle] })],
);

export type User = typeof users.$inferSelect;
export type UserRole = Role;
export type Ticket = typeof tickets.$inferSelect;
export type Reply = typeof replies.$inferSelect;
export type TicketEvent = typeof ticketEvents.$inferSelect;
