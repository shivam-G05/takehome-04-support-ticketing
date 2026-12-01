/**
 * "Nothing in the timeline can be edited or deleted, including by supervisors."
 * These tests go around the services and talk SQL directly, to show the
 * database itself refuses — not just the absence of an edit endpoint.
 */
import { ilike, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ticketEvents, tickets } from "../../src/db/schema.js";
import { addReply, createTicket } from "../../src/services/tickets.js";
import { createTestDb, expectDbError } from "../helpers/db.js";

let t: Awaited<ReturnType<typeof createTestDb>>;
let ticketId: number;

beforeAll(async () => {
  t = await createTestDb();
  const now = new Date("2026-11-02T09:00:00Z");
  const ticket = await createTicket(t.as(t.supervisor, now), {
    subject: "Refund request",
    description: "Charged twice for November.",
    requesterName: "Lee",
    requesterEmail: "lee@example.com",
    priority: "high",
    category: "billing",
    assigneeId: t.jordan.id,
  });
  ticketId = ticket.id;
  await addReply(t.as(t.jordan, now), ticketId, { body: "Refund issued.", isInternal: false, fromCustomer: false });
});
afterAll(async () => {
  await t.close();
});

describe("append-only history", () => {
  it.each([
    ["update a timeline event", sql`update ticket_events set to_value = 'closed'`],
    ["delete a timeline event", sql`delete from ticket_events`],
    ["truncate the timeline", sql`truncate ticket_events`],
    ["edit a reply", sql`update replies set body = 'rewritten'`],
    ["delete a reply", sql`delete from replies`],
  ])("refuses to %s", async (_label, statement) => {
    await expectDbError(t.db.execute(statement), /append-only/);
  });

  it("refuses to delete a ticket that has history", async () => {
    await expectDbError(t.db.execute(sql`delete from tickets where id = ${ticketId}`), /foreign key/);
  });

  it("still allows adding to the history", async () => {
    const before = await t.db.$count(ticketEvents);
    await addReply(t.as(t.jordan, new Date("2026-11-02T10:00:00Z")), ticketId, {
      body: "Customer confirmed.",
      isInternal: true,
      fromCustomer: false,
    });
    expect(await t.db.$count(ticketEvents)).toBe(before + 1);
  });

  it("finds tickets by part of a word through the trigram index", async () => {
    const found = await t.db.select({ id: tickets.id }).from(tickets).where(ilike(tickets.searchText, "%refun%"));
    expect(found).toEqual([{ id: ticketId }]);
  });
});
