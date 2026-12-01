import { isReopen } from "./transitions.js";
import type { Priority, TicketStatus } from "./types.js";

/**
 * The response clock.
 *
 * - It runs while a ticket is New or Open, pauses while Pending (waiting on the
 *   customer), and stops at Resolved/Closed.
 * - Time adds up within a "cycle": Pending → Open resumes where it left off.
 * - A reopen (Resolved/Closed → Open) starts a new cycle with a fresh clock,
 *   so a reopened ticket can breach again.
 *
 * The state is stored on the ticket. `dueAt` is the moment the ticket breaches
 * while the clock runs, and null while it doesn't — so "which tickets are
 * breaching?" is just `due_at <= now()`, with no background job.
 */
export type SlaState = {
  cycle: number;
  /** Seconds used in this cycle before the current run started. */
  elapsedS: number;
  /** When the current run started; null while paused or stopped. */
  runningSince: Date | null;
  /** When this ticket breaches; null exactly when runningSince is null. */
  dueAt: Date | null;
};

const HOUR_S = 60 * 60;

/** Target response time per priority. */
export const TARGET_S: Record<Priority, number> = {
  urgent: 1 * HOUR_S,
  high: 4 * HOUR_S,
  normal: 24 * HOUR_S,
  low: 72 * HOUR_S,
};

/** A ticket is "at risk" in the last quarter of its target. */
export const AT_RISK_FRACTION = 0.25;

export function clockRunsIn(status: TicketStatus): boolean {
  return status === "new" || status === "open";
}

/** The clock of a brand-new ticket: cycle 1, running from now. */
export function newClock(priority: Priority, now: Date): SlaState {
  return run({ cycle: 1, elapsedS: 0, runningSince: null, dueAt: null }, priority, now);
}

function run(state: SlaState, priority: Priority, now: Date): SlaState {
  const remainingS = TARGET_S[priority] - state.elapsedS;
  return { ...state, runningSince: now, dueAt: new Date(now.getTime() + remainingS * 1000) };
}

function stop(state: SlaState, now: Date): SlaState {
  if (!state.runningSince) return state;
  const ranS = Math.max(0, Math.floor((now.getTime() - state.runningSince.getTime()) / 1000));
  return { ...state, elapsedS: state.elapsedS + ranS, runningSince: null, dueAt: null };
}

/** The clock after a status change. Assumes the move itself was already checked. */
export function afterStatusChange(
  state: SlaState,
  priority: Priority,
  from: TicketStatus,
  to: TicketStatus,
  now: Date,
): SlaState {
  if (isReopen(from, to)) {
    return run({ cycle: state.cycle + 1, elapsedS: 0, runningSince: null, dueAt: null }, priority, now);
  }
  const running = state.runningSince !== null;
  if (clockRunsIn(to) && !running) return run(state, priority, now);
  if (!clockRunsIn(to) && running) return stop(state, now);
  return state;
}

/** A priority change moves the due time of a running clock; time already used is kept. */
export function afterPriorityChange(state: SlaState, priority: Priority): SlaState {
  if (!state.runningSince) return state;
  const remainingS = TARGET_S[priority] - state.elapsedS;
  return { ...state, dueAt: new Date(state.runningSince.getTime() + remainingS * 1000) };
}

/** Seconds used in this cycle, including the run in progress. */
export function elapsedSeconds(state: SlaState, now: Date): number {
  return stop(state, now).elapsedS;
}

export type SlaHealth = "on_track" | "at_risk" | "breached" | "paused";

/**
 * "paused" covers Pending, Resolved and Closed: a stopped clock can't breach,
 * so those tickets never raise an alert, even if they breached earlier.
 */
export function slaHealth(state: SlaState, priority: Priority, now: Date): SlaHealth {
  if (!state.dueAt) return "paused";
  const msLeft = state.dueAt.getTime() - now.getTime();
  if (msLeft <= 0) return "breached";
  if (msLeft <= TARGET_S[priority] * AT_RISK_FRACTION * 1000) return "at_risk";
  return "on_track";
}

export function hasAlert(health: SlaHealth): boolean {
  return health === "at_risk" || health === "breached";
}
