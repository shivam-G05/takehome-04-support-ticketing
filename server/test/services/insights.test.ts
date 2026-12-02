/**
 * SLA alerts and dashboard numbers, with the clock under the test's control.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { tickets } from "../../src/db/schema.js";
import { hasAlert, slaHealth } from "../../src/domain/sla.js";
import type { Actor } from "../../src/domain/types.js";
import { countAlerts, listAlerts } from "../../src/services/alerts.js";
import { getDashboard, weekStart } from "../../src/services/dashboard.js";
import { slaStateOf } from "../../src/services/ticket-store.js";
import {
  acknowledgeAlert,
  archiveTicket,
  changeStatus,
  createTicket,
  type NewTicket,
} from "../../src/services/tickets.js";
import { createTestDb, expectRefused } from "../helpers/db.js";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe("SLA alerts", () => {
  let t: Awaited<ReturnType<typeof createTestDb>>;
  // A Monday, so dashboard weeks line up with the test's days.
  const T0 = new Date("2026-11-02T09:00:00Z");
  const at = (ms: number) => new Date(T0.getTime() + ms);

  beforeAll(async () => {
    t = await createTestDb();
  });
  afterAll(async () => {
    await t.close();
  });

  async function make(priority: NewTicket["priority"], assignee: Actor | null, start = T0) {
    const ticket = await createTicket(t.as(t.supervisor, start), {
      subject: `${priority} ticket`,
      description: "x",
      requesterName: "C",
      requesterEmail: "c@example.com",
      priority,
      category: "bug",
      assigneeId: assignee?.id ?? null,
    });
    return ticket.id;
  }
  const alertIds = async (actor: Actor, now: Date) => (await listAlerts(t.db, actor, now)).map((a) => a.id);

  it("raises an alert in the last quarter of the target, and keeps it once breached", async () => {
    const id = await make("urgent", t.jordan); // 1h target → at risk from 45 min
    expect(await alertIds(t.supervisor, at(44 * MIN))).not.toContain(id);
    expect(await alertIds(t.supervisor, at(46 * MIN))).toContain(id);
    expect(await alertIds(t.supervisor, at(2 * HOUR))).toContain(id);
  });

  it("clears on acknowledgement, and returns only after a reopen that breaches again", async () => {
    const id = await make("urgent", t.jordan);
    await changeStatus(t.as(t.jordan, at(5 * MIN)), id, "open");

    // Breached at 1h; only the assignee (or a supervisor) can acknowledge.
    await expectRefused(acknowledgeAlert(t.as(t.riley, at(61 * MIN)), id), 404, /not found/);
    await acknowledgeAlert(t.as(t.jordan, at(61 * MIN)), id);
    expect(await alertIds(t.jordan, at(62 * MIN))).not.toContain(id);
    expect(await alertIds(t.supervisor, at(5 * HOUR))).not.toContain(id); // still breached, still acknowledged

    // Resolve, then reopen: a new cycle with a fresh 1h clock.
    await changeStatus(t.as(t.jordan, at(70 * MIN)), id, "resolved");
    await changeStatus(t.as(t.jordan, at(80 * MIN)), id, "open");
    expect(await alertIds(t.jordan, at(90 * MIN))).not.toContain(id); // 10 min into the new cycle
    expect(await alertIds(t.jordan, at(141 * MIN))).toContain(id); // breached again → back
  });

  it("never alerts while the clock is paused in Pending", async () => {
    const id = await make("urgent", t.jordan);
    await changeStatus(t.as(t.jordan, at(10 * MIN)), id, "open");
    await changeStatus(t.as(t.jordan, at(20 * MIN)), id, "pending");
    expect(await alertIds(t.jordan, at(3 * HOUR))).not.toContain(id);
  });

  it("leaves archived tickets out", async () => {
    const id = await make("urgent", t.jordan);
    await archiveTicket(t.as(t.jordan, at(MIN)), id);
    expect(await alertIds(t.supervisor, at(2 * HOUR))).not.toContain(id);
  });

  it("shows agents only alerts on tickets they can see, and says which they can acknowledge", async () => {
    const mine = await make("urgent", t.jordan);
    const theirs = await make("urgent", t.riley);
    const unassigned = await make("urgent", null);
    const now = at(2 * HOUR);

    const forJordan = await listAlerts(t.db, t.jordan, now);
    expect(forJordan.map((a) => a.id)).toEqual(expect.arrayContaining([mine, unassigned]));
    expect(forJordan.map((a) => a.id)).not.toContain(theirs);
    expect(forJordan.find((a) => a.id === mine)?.canAcknowledge).toBe(true);
    expect(forJordan.find((a) => a.id === unassigned)?.canAcknowledge).toBe(false);
    expect(await countAlerts(t.db, t.jordan, now)).toBe(forJordan.length);
  });

  it("agrees with the domain's slaHealth for every ticket, at the boundaries of every priority", async () => {
    const start = at(30 * DAY);
    for (const p of ["urgent", "high", "normal", "low"] as const) await make(p, t.jordan, start);
    const rows = await t.db.select().from(tickets);

    for (const offsetH of [0.5, 0.74, 0.76, 1.01, 2.9, 3.1, 4.1, 17.9, 18.1, 24.1, 53.9, 54.1, 72.1]) {
      const now = new Date(start.getTime() + offsetH * HOUR);
      const listed = new Set(await alertIds(t.supervisor, now));
      const acked = new Set((await t.db.query.alertAcks.findMany()).map((a) => `${a.ticketId}:${a.slaCycle}`));
      for (const row of rows.filter((r) => r.archivedAt === null)) {
        const expected = hasAlert(slaHealth(slaStateOf(row), row.priority, now)) && !acked.has(`${row.id}:${row.slaCycle}`);
        expect(listed.has(row.id), `ticket ${row.id} (${row.priority}) at +${offsetH}h`).toBe(expected);
      }
    }
  });
});

describe("dashboard", () => {
  let t: Awaited<ReturnType<typeof createTestDb>>;
  const MONDAY = new Date("2026-11-30T00:00:00Z");
  const now = new Date(MONDAY.getTime() + 2 * DAY + 10 * HOUR); // Wednesday of the current week
  const weeksAgo = (w: number, plusHours = 12) => new Date(MONDAY.getTime() - w * 7 * DAY + plusHours * HOUR);

  beforeAll(async () => {
    t = await createTestDb();
    const make = async (assignee: Actor | null, created: Date, priority: NewTicket["priority"] = "normal") =>
      (
        await createTicket(t.as(t.supervisor, created), {
          subject: "s",
          description: "d",
          requesterName: "C",
          requesterEmail: "c@example.com",
          priority,
          category: "other",
          assigneeId: assignee?.id ?? null,
        })
      ).id;
    const resolve = async (id: number, who: Actor, when: Date) => {
      await changeStatus(t.as(who, when), id, "open");
      await changeStatus(t.as(who, new Date(when.getTime() + HOUR)), id, "resolved");
    };

    // Resolved 3 weeks ago, 3 weeks ago, and this week (Jordan); last week (Riley).
    await resolve(await make(t.jordan, weeksAgo(3, 0)), t.jordan, weeksAgo(3));
    await resolve(await make(t.jordan, weeksAgo(3, 0)), t.jordan, weeksAgo(3, 20));
    await resolve(await make(t.jordan, weeksAgo(0, 0)), t.jordan, weeksAgo(0));
    await resolve(await make(t.riley, weeksAgo(1, 0)), t.riley, weeksAgo(1));
    // Resolved 10 weeks ago: outside the chart.
    await resolve(await make(t.riley, weeksAgo(10, 0)), t.riley, weeksAgo(10));

    // Live work at `now`: one breaching (urgent since Monday), one fine, one pending, one unassigned.
    await make(t.jordan, MONDAY, "urgent");
    await make(t.riley, new Date(now.getTime() - HOUR), "low");
    const pending = await make(t.riley, MONDAY);
    await changeStatus(t.as(t.riley, MONDAY), pending, "open");
    await changeStatus(t.as(t.riley, MONDAY), pending, "pending");
    await make(null, new Date(now.getTime() - HOUR), "low");
    // Archived: counted nowhere.
    const archived = await make(t.jordan, MONDAY, "urgent");
    await archiveTicket(t.as(t.supervisor, MONDAY), archived);
  });
  afterAll(async () => {
    await t.close();
  });

  it("weeks start on Monday 00:00 UTC", () => {
    expect(weekStart(new Date("2026-12-06T23:59:00Z")).toISOString()).toBe("2026-11-30T00:00:00.000Z"); // Sunday
    expect(weekStart(new Date("2026-11-30T00:00:00Z")).toISOString()).toBe("2026-11-30T00:00:00.000Z");
  });

  it("gives the headline numbers", async () => {
    const d = await getDashboard(t.db, t.supervisor, now);
    expect(d.headline).toEqual({ open: 3, pending: 1, resolvedThisWeek: 1, breaching: 1, atRisk: 0 });
  });

  it("breaks tickets down by status and by agent", async () => {
    const d = await getDashboard(t.db, t.supervisor, now);
    expect(Object.fromEntries(d.byStatus.map((s) => [s.status, s.count]))).toEqual({
      new: 3,
      open: 0,
      pending: 1,
      resolved: 5,
      closed: 0,
    });
    expect(d.byAgent).toEqual([
      { id: t.jordan.id, name: "Jordan", active: 1, pending: 0, resolved: 3, breaching: 1 },
      { id: t.riley.id, name: "Riley", active: 1, pending: 1, resolved: 2, breaching: 0 },
    ]);
    expect(d.unassigned).toEqual({ active: 1, pending: 0, breaching: 0 });
  });

  it("charts tickets resolved per week over the last eight weeks, oldest first", async () => {
    const d = await getDashboard(t.db, t.supervisor, now);
    expect(d.resolvedPerWeek).toHaveLength(8);
    expect(d.resolvedPerWeek[0]?.week).toBe("2026-10-12");
    expect(d.resolvedPerWeek.map((w) => w.count)).toEqual([0, 0, 0, 0, 2, 0, 1, 1]);
  });

  it("scopes an agent's dashboard to the tickets they can see", async () => {
    const d = await getDashboard(t.db, t.riley, now);
    expect(d.headline).toMatchObject({ open: 2, pending: 1, breaching: 0 }); // own active + unassigned
    expect(d.byAgent.map((a) => a.name)).toEqual(["Riley"]);
    expect(d.resolvedPerWeek.map((w) => w.count)).toEqual([0, 0, 0, 0, 0, 0, 1, 0]);
  });
});
