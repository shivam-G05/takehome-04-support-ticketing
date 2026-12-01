import { and, asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { alertAcks, ticketEvents, tickets } from "../../src/db/schema.js";
import type { Actor } from "../../src/domain/types.js";
import {
  acknowledgeAlert,
  addCollaborator,
  addReply,
  archiveTicket,
  assignTicket,
  changeStatus,
  claimTicket,
  createTicket,
  restoreTicket,
  updateTicket,
  type NewTicket,
} from "../../src/services/tickets.js";
import { createTestDb, expectRefused } from "../helpers/db.js";

const T0 = new Date("2026-11-02T09:00:00Z");
const at = (hours: number) => new Date(T0.getTime() + hours * 3600_000);
const DAYS = 24;

let t: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});

function ticketInput(overrides: Partial<NewTicket> = {}): NewTicket {
  return {
    subject: "Export button does nothing",
    description: "Clicking Export on the invoices page shows a spinner forever.",
    requesterName: "Dana Customer",
    requesterEmail: "dana@example.com",
    priority: "normal",
    category: "bug",
    ...overrides,
  };
}

/** A ticket assigned to `agent`, created by the supervisor at T0. */
function ticketFor(agent: Actor, overrides: Partial<NewTicket> = {}) {
  return createTicket(t.as(t.supervisor, T0), ticketInput({ assigneeId: agent.id, ...overrides }));
}

async function timeline(ticketId: number) {
  return t.db
    .select()
    .from(ticketEvents)
    .where(eq(ticketEvents.ticketId, ticketId))
    .orderBy(asc(ticketEvents.createdAt), asc(ticketEvents.id));
}

async function reload(ticketId: number) {
  const [row] = await t.db.select().from(tickets).where(eq(tickets.id, ticketId));
  return row!;
}

describe("creating and editing", () => {
  it("creates a New ticket with a running clock and a timeline", async () => {
    const ticket = await ticketFor(t.jordan);
    expect(ticket).toMatchObject({ status: "new", assigneeId: t.jordan.id, slaCycle: 1, slaDueAt: at(24) });
    expect((await timeline(ticket.id)).map((e) => e.type)).toEqual(["created", "assigned"]);
  });

  it("doesn't let an agent create a ticket assigned to someone else", async () => {
    await expectRefused(
      createTicket(t.as(t.jordan, T0), ticketInput({ assigneeId: t.riley.id })),
      403,
      "only assign a new ticket to themselves",
    );
  });

  it("moves the due time when the priority changes and records what changed", async () => {
    const ticket = await ticketFor(t.jordan, { priority: "low" }); // 72h
    const edited = await updateTicket(t.as(t.jordan, at(1)), ticket.id, { priority: "urgent", subject: "Export broken" });
    expect(edited.slaDueAt).toEqual(at(1)); // urgent: 1h from when the clock started (T0)
    const events = await timeline(ticket.id);
    expect(events.at(-1)).toMatchObject({
      type: "edited",
      meta: { fields: ["subject", "priority"], priority: { from: "low", to: "urgent" } },
    });
  });
});

describe("lifecycle", () => {
  it("rejects an illegal move with a reason and changes nothing", async () => {
    const ticket = await ticketFor(t.jordan);
    await expectRefused(changeStatus(t.as(t.jordan, at(1)), ticket.id, "pending"), 409, "can't move from New to Pending");
    expect((await reload(ticket.id)).status).toBe("new");
    expect(await timeline(ticket.id)).toHaveLength(2);
  });

  it("pauses the clock while Pending; a customer reply reopens it and resumes the clock", async () => {
    const ticket = await ticketFor(t.jordan); // 24h target
    await changeStatus(t.as(t.jordan, at(1)), ticket.id, "open");
    const pending = await changeStatus(t.as(t.jordan, at(2)), ticket.id, "pending");
    expect(pending).toMatchObject({ slaElapsedS: 2 * 3600, slaRunningSince: null, slaDueAt: null });

    await addReply(t.as(t.jordan, at(10)), ticket.id, {
      body: "Still broken in Firefox.",
      isInternal: false,
      fromCustomer: true,
    });
    const resumed = await reload(ticket.id);
    expect(resumed.status).toBe("open");
    expect(resumed.slaDueAt).toEqual(at(10 + 22)); // the 8 hours in Pending didn't count

    const last = (await timeline(ticket.id)).slice(-2);
    expect(last.map((e) => [e.type, e.fromValue, e.toValue])).toEqual([
      ["reply_added", null, null],
      ["status_changed", "pending", "open"],
    ]);
    expect(last[1]!.meta).toEqual({ trigger: "customer_reply" });
  });

  it("only lets supervisors close, and only resolved tickets", async () => {
    const ticket = await ticketFor(t.jordan);
    await changeStatus(t.as(t.jordan, at(1)), ticket.id, "open");
    await expectRefused(changeStatus(t.as(t.supervisor, at(2)), ticket.id, "closed"), 409, "Resolve it first");
    await changeStatus(t.as(t.jordan, at(2)), ticket.id, "resolved");
    await expectRefused(changeStatus(t.as(t.jordan, at(3)), ticket.id, "closed"), 403, "Only supervisors can close");

    const closed = await changeStatus(t.as(t.supervisor, at(3)), ticket.id, "closed");
    expect(closed).toMatchObject({ status: "closed", closedAt: at(3) });
  });

  it("reopens a closed ticket inside the window with a fresh clock, and refuses after it", async () => {
    const ticket = await ticketFor(t.jordan, { priority: "high" });
    await changeStatus(t.as(t.jordan, at(1)), ticket.id, "open");
    await changeStatus(t.as(t.jordan, at(2)), ticket.id, "resolved");
    await changeStatus(t.as(t.supervisor, at(3)), ticket.id, "closed");

    const reopened = await changeStatus(t.as(t.jordan, at(3 + 6 * DAYS)), ticket.id, "open");
    expect(reopened).toMatchObject({ status: "open", closedAt: null, slaCycle: 2, slaElapsedS: 0 });
    expect(reopened.slaDueAt).toEqual(at(3 + 6 * DAYS + 4));

    const other = await ticketFor(t.jordan);
    await changeStatus(t.as(t.jordan, at(1)), other.id, "open");
    await changeStatus(t.as(t.jordan, at(2)), other.id, "resolved");
    await changeStatus(t.as(t.supervisor, at(3)), other.id, "closed");
    await expectRefused(changeStatus(t.as(t.jordan, at(3 + 8 * DAYS)), other.id, "open"), 409, "within 7 days");
  });
});

describe("who can act", () => {
  it("hides another agent's ticket and refuses reassignment by agents", async () => {
    const ticket = await ticketFor(t.jordan);
    await expectRefused(changeStatus(t.as(t.riley, at(1)), ticket.id, "open"), 404, "not found");
    await expectRefused(assignTicket(t.as(t.jordan, at(1)), ticket.id, t.riley.id), 403, "Only supervisors can reassign");

    await assignTicket(t.as(t.supervisor, at(1)), ticket.id, t.riley.id);
    await changeStatus(t.as(t.riley, at(2)), ticket.id, "open");
    await expectRefused(changeStatus(t.as(t.jordan, at(2)), ticket.id, "pending"), 404, "not found");
  });

  it("lets an agent claim an unassigned ticket once", async () => {
    const ticket = await createTicket(t.as(t.supervisor, T0), ticketInput());
    await claimTicket(t.as(t.jordan, at(1)), ticket.id);
    await expectRefused(claimTicket(t.as(t.riley, at(1)), ticket.id), 404, "not found");
    expect((await reload(ticket.id)).assigneeId).toBe(t.jordan.id);
  });

  it("lets a collaborator reply and move the ticket, but not acknowledge its alert", async () => {
    const ticket = await ticketFor(t.jordan, { priority: "urgent" });
    await addCollaborator(t.as(t.jordan, at(0.1)), ticket.id, t.riley.id);
    await addReply(t.as(t.riley, at(0.2)), ticket.id, { body: "Looking at the logs.", isInternal: true, fromCustomer: false });
    await changeStatus(t.as(t.riley, at(0.3)), ticket.id, "open");
    await expectRefused(acknowledgeAlert(t.as(t.riley, at(2)), ticket.id), 403, "assignee or a supervisor");
  });

  it("removes the new assignee from the collaborators", async () => {
    const ticket = await ticketFor(t.jordan);
    await addCollaborator(t.as(t.jordan, at(1)), ticket.id, t.riley.id);
    await assignTicket(t.as(t.supervisor, at(2)), ticket.id, t.riley.id);
    await expectRefused(addCollaborator(t.as(t.supervisor, at(3)), ticket.id, t.riley.id), 409, "already the ticket's assignee");
  });

  it("refuses changes to an archived ticket until it is restored", async () => {
    const ticket = await ticketFor(t.jordan);
    await archiveTicket(t.as(t.jordan, at(1)), ticket.id);
    await expectRefused(changeStatus(t.as(t.supervisor, at(2)), ticket.id, "open"), 403, "Restore it first");
    await restoreTicket(t.as(t.jordan, at(3)), ticket.id);
    await changeStatus(t.as(t.jordan, at(4)), ticket.id, "open");
    expect((await timeline(ticket.id)).map((e) => e.type)).toEqual([
      "created",
      "assigned",
      "archived",
      "restored",
      "status_changed",
    ]);
  });
});

describe("SLA alerts", () => {
  it("acknowledges per cycle, so the alert returns after a reopen", async () => {
    const ticket = await ticketFor(t.jordan, { priority: "urgent" }); // due T0+1h, at risk from T0+45m
    await expectRefused(acknowledgeAlert(t.as(t.jordan, at(0.5)), ticket.id), 409, "isn't breaching");

    await acknowledgeAlert(t.as(t.jordan, at(0.8)), ticket.id);
    await acknowledgeAlert(t.as(t.jordan, at(0.9)), ticket.id); // harmless repeat

    await changeStatus(t.as(t.jordan, at(1)), ticket.id, "open");
    await changeStatus(t.as(t.jordan, at(2)), ticket.id, "resolved");
    await changeStatus(t.as(t.jordan, at(3)), ticket.id, "open"); // reopen → cycle 2, due at +4h

    // The cycle-1 acknowledgement doesn't cover cycle 2: the breach shows again until acknowledged.
    const acksFor = (cycle: number) =>
      t.db.select().from(alertAcks).where(and(eq(alertAcks.ticketId, ticket.id), eq(alertAcks.slaCycle, cycle)));
    expect(await acksFor(2)).toHaveLength(0);

    await acknowledgeAlert(t.as(t.jordan, at(5)), ticket.id);
    expect(await acksFor(1)).toHaveLength(1);
    expect(await acksFor(2)).toHaveLength(1);
    expect((await timeline(ticket.id)).filter((e) => e.type === "alert_acknowledged")).toHaveLength(2);
  });
});

describe("replies", () => {
  it("refuses a customer reply marked internal", async () => {
    const ticket = await ticketFor(t.jordan);
    await expectRefused(
      addReply(t.as(t.jordan, at(1)), ticket.id, { body: "hi", isInternal: true, fromCustomer: true }),
      422,
      "can't be an internal note",
    );
  });
});
