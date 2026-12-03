// Mirrors the API's response shapes. Kept separate from the server on purpose
// so the client and API deploy independently (see decisions).
// Dates arrive as ISO strings.

export type UserRole = "agent" | "supervisor";

export type User = {
  id: number;
  email: string;
  name: string;
  role: UserRole;
};

export type UserRef = { id: number; name: string };
export type TeamMember = UserRef & { role: UserRole };

export const STATUSES = ["new", "open", "pending", "resolved", "closed"] as const;
export type TicketStatus = (typeof STATUSES)[number];

/** Highest first, the order people scan in. */
export const PRIORITIES = ["urgent", "high", "normal", "low"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const CATEGORIES = ["bug", "billing", "how_to", "account", "other"] as const;
export type Category = (typeof CATEGORIES)[number];

export type SlaHealth = "on_track" | "at_risk" | "breached" | "paused";

export type Sla = {
  health: SlaHealth;
  dueAt: string | null;
  cycle: number;
  elapsedS: number;
  targetS: number;
};

export type Action =
  | "view"
  | "edit"
  | "changeStatus"
  | "close"
  | "reply"
  | "assign"
  | "claim"
  | "addCollaborator"
  | "removeCollaborator"
  | "archive"
  | "restore"
  | "acknowledgeAlert";

export type TicketDetail = {
  id: number;
  subject: string;
  description: string;
  requesterName: string;
  requesterEmail: string;
  priority: Priority;
  category: Category;
  status: TicketStatus;
  assigneeId: number | null;
  createdById: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  closedAt: string | null;
  assignee: UserRef | null;
  createdBy: UserRef;
  collaborators: UserRef[];
  sla: Sla & { acknowledged: boolean };
  breachEmail: { sentAt: string; recipients: string[] } | null;
  allowedStatuses: TicketStatus[];
  reopenUntil: string | null;
  permissions: Record<Action, boolean>;
};

export type TicketFields = {
  subject: string;
  description: string;
  requesterName: string;
  requesterEmail: string;
  priority: Priority;
  category: Category;
};

export type Reply = {
  id: number;
  body: string;
  isInternal: boolean;
  authorType: "agent" | "customer";
  author: UserRef;
  createdAt: string;
};

export type TimelineEventType =
  | "created"
  | "edited"
  | "status_changed"
  | "assigned"
  | "collaborator_added"
  | "collaborator_removed"
  | "reply_added"
  | "archived"
  | "restored"
  | "alert_acknowledged";

export type TimelineEntry = {
  id: number;
  type: TimelineEventType;
  createdAt: string;
  actor: UserRef;
  from: string | null;
  to: string | null;
  fromUser: UserRef | null;
  toUser: UserRef | null;
  reply: { id: number; body: string; isInternal: boolean; authorType: "agent" | "customer" } | null;
  meta: Record<string, unknown>;
};
