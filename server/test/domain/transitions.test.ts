import { describe, expect, it } from "vitest";
import { checkTransition, REOPEN_WINDOW_MS } from "../../src/domain/transitions.js";
import { STATUSES, type TicketStatus } from "../../src/domain/types.js";

const now = new Date("2026-11-10T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

const LEGAL: [TicketStatus, TicketStatus][] = [
  ["new", "open"],
  ["open", "pending"],
  ["open", "resolved"],
  ["pending", "open"],
  ["pending", "resolved"],
  ["resolved", "open"],
  ["resolved", "closed"],
  ["closed", "open"],
];

describe("checkTransition", () => {
  // All 25 pairs: exactly the listed moves are legal, everything else is refused with a reason.
  for (const from of STATUSES) {
    for (const to of STATUSES) {
      const legal = LEGAL.some(([f, t]) => f === from && t === to);
      it(`${from} → ${to} is ${legal ? "allowed" : "refused"}`, () => {
        const result = checkTransition(from, to, { closedAt: from === "closed" ? now : null, now });
        expect(result.ok).toBe(legal);
        if (!result.ok) expect(result.reason.length).toBeGreaterThan(10);
      });
    }
  }

  it("marks moves back to Open from Resolved or Closed as reopens", () => {
    expect(checkTransition("resolved", "open", { closedAt: null, now })).toEqual({ ok: true, reopen: true });
    expect(checkTransition("closed", "open", { closedAt: now, now })).toEqual({ ok: true, reopen: true });
    expect(checkTransition("pending", "open", { closedAt: null, now })).toEqual({ ok: true, reopen: false });
  });

  it("allows a reopen right up to the end of the window, and refuses it after", () => {
    const justInside = new Date(now.getTime() - REOPEN_WINDOW_MS);
    const justOutside = new Date(now.getTime() - REOPEN_WINDOW_MS - 1000);
    expect(checkTransition("closed", "open", { closedAt: justInside, now }).ok).toBe(true);

    const late = checkTransition("closed", "open", { closedAt: justOutside, now });
    expect(late).toMatchObject({ ok: false, reason: expect.stringContaining("within 7 days") });
  });

  it("explains why a ticket that isn't resolved can't be closed", () => {
    expect(checkTransition("open", "closed", { closedAt: null, now })).toMatchObject({
      ok: false,
      reason: expect.stringContaining("Resolve it first"),
    });
  });

  it("lists the moves that are possible from the current status", () => {
    expect(checkTransition("new", "pending", { closedAt: null, now })).toMatchObject({
      ok: false,
      reason: "A ticket can't move from New to Pending. From New it can move to Open.",
    });
  });

  it("refuses a reopen when the close time is missing rather than allowing it", () => {
    expect(checkTransition("closed", "open", { closedAt: null, now: new Date(now.getTime() + DAY) }).ok).toBe(false);
  });
});
