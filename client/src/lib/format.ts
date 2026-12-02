import type { Category, Priority, SlaHealth, TicketStatus } from "../api/types";

export const STATUS_LABELS: Record<TicketStatus, string> = {
  new: "New",
  open: "Open",
  pending: "Pending",
  resolved: "Resolved",
  closed: "Closed",
};

export const PRIORITY_LABELS: Record<Priority, string> = {
  urgent: "Urgent",
  high: "High",
  normal: "Normal",
  low: "Low",
};

export const CATEGORY_LABELS: Record<Category, string> = {
  bug: "Bug",
  billing: "Billing",
  how_to: "How-to",
  account: "Account",
  other: "Other",
};

export const SLA_LABELS: Record<SlaHealth, string> = {
  on_track: "On track",
  at_risk: "At risk",
  breached: "Breached",
  paused: "Clock stopped",
};

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const dateOnly = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function formatDateTime(iso: string): string {
  return dateTime.format(new Date(iso));
}

export function formatDate(iso: string): string {
  return dateOnly.format(new Date(iso));
}

/** 3h 05m, 2d 4h, 45m — the two largest units are enough to act on. */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(Math.abs(totalSeconds)));
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${m}m`;
}

/** "due in 3h 05m" / "overdue by 20m", relative to now. */
export function formatDue(dueAt: string, now = Date.now()): string {
  const diffS = (new Date(dueAt).getTime() - now) / 1000;
  return diffS >= 0 ? `due in ${formatDuration(diffS)}` : `overdue by ${formatDuration(diffS)}`;
}
