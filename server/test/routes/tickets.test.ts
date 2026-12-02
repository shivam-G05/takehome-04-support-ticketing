/**
 * The ticket API over HTTP: every rule is enforced by the server, whatever
 * the client shows. Runs the real app on PGlite with the real migrations.
 */
import request from "supertest";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "../../src/auth/passwords.js";
import { users } from "../../src/db/schema.js";
import { createTestApp, type Client, type TestApp } from "../helpers/api.js";

let t: TestApp;
let sup: Client;
let jordan: Client;
let riley: Client;

beforeAll(async () => {
  t = await createTestApp();
  sup = await t.clientFor(t.supervisor);
  jordan = await t.clientFor(t.jordan);
  riley = await t.clientFor(t.riley);
});
afterAll(async () => {
  await t.close();
});

const newTicket = (overrides: object = {}) => ({
  subject: "Invoice PDF is blank",
  description: "Downloading any invoice gives an empty PDF since Monday.",
  requesterName: "Dana Customer",
  requesterEmail: "Dana@Example.com",
  priority: "high",
  category: "billing",
  ...overrides,
});

async function ticketFor(assigneeId: number | null) {
  const res = await sup.post("/tickets", newTicket({ assigneeId }));
  expect(res.status).toBe(201);
  return res.body.ticket.id as number;
}

describe("authentication", () => {
  it("refuses API calls without a session", async () => {
    const res = await request(t.app).get("/api/tickets/1");
    expect(res.status).toBe(401);
  });

  it("logs in with email and password, case-insensitively on the email", async () => {
    await t.db.update(users).set({ passwordHash: await hashPassword("pw-123") }).where(eq(users.id, t.jordan.id));
    const ok = await request(t.app).post("/api/auth/login").send({ email: "JORDAN@test.local", password: "pw-123" });
    expect(ok.status).toBe(200);
    expect(ok.body.user).toMatchObject({ id: t.jordan.id, role: "agent" });
    expect(ok.headers["set-cookie"]?.[0]).toMatch(/HttpOnly/);

    const bad = await request(t.app).post("/api/auth/login").send({ email: "jordan@test.local", password: "nope" });
    expect(bad.status).toBe(401);
  });

  it("refuses writes that are not JSON (CSRF defence)", async () => {
    const res = await request(t.app).post("/api/auth/logout").type("form").send("x=1");
    expect(res.status).toBe(415);
  });
});

describe("creating and editing tickets", () => {
  it("creates a ticket and returns it with the caller's permissions", async () => {
    const res = await sup.post("/tickets", newTicket({ assigneeId: t.jordan.id }));
    expect(res.status).toBe(201);
    expect(res.body.ticket).toMatchObject({
      status: "new",
      requesterEmail: "dana@example.com",
      assignee: { id: t.jordan.id, name: "Jordan" },
      allowedStatuses: ["open"],
      sla: { health: "on_track", cycle: 1, targetS: 4 * 3600 },
      permissions: { assign: true, close: true, claim: false },
    });
  });

  it("validates input with a readable message", async () => {
    const res = await sup.post("/tickets", newTicket({ subject: "  " }));
    expect(res.status).toBe(422);
    expect(res.body.error.message).toMatch(/Subject is required/);
  });

  it("does not let an agent create a ticket for someone else", async () => {
    const res = await jordan.post("/tickets", newTicket({ assigneeId: t.riley.id }));
    expect(res.status).toBe(403);
  });

  it("refuses to change status or assignee through an edit", async () => {
    const id = await ticketFor(t.jordan.id);
    const res = await jordan.patch(`/tickets/${id}`, { status: "closed" });
    expect(res.status).toBe(422);
  });

  it("lets the assignee edit, and records the edit in the timeline", async () => {
    const id = await ticketFor(t.jordan.id);
    const res = await jordan.patch(`/tickets/${id}`, { priority: "urgent", subject: "All invoices blank" });
    expect(res.status).toBe(200);
    expect(res.body.ticket).toMatchObject({ priority: "urgent", subject: "All invoices blank" });

    const timeline = await jordan.get(`/tickets/${id}/timeline`);
    const edit = timeline.body.events.find((e: { type: string }) => e.type === "edited");
    expect(edit.meta).toMatchObject({ priority: { from: "high", to: "urgent" } });
    expect(edit.actor.name).toBe("Jordan");
  });
});

describe("who can see and act on a ticket (enforced by the server)", () => {
  it("hides another agent's ticket entirely (404, not 403)", async () => {
    const id = await ticketFor(t.jordan.id);
    expect((await riley.get(`/tickets/${id}`)).status).toBe(404);
    expect((await riley.post(`/tickets/${id}/status`, { to: "open" })).status).toBe(404);
    expect((await riley.get(`/tickets/${id}/timeline`)).status).toBe(404);
  });

  it("does not let an agent reassign, even their own ticket", async () => {
    const id = await ticketFor(t.jordan.id);
    const res = await jordan.post(`/tickets/${id}/assign`, { assigneeId: t.riley.id });
    expect(res.status).toBe(403);
    expect(res.body.error.message).toBe("Only supervisors can reassign tickets.");
  });

  it("lets a supervisor reassign, and the old assignee loses access", async () => {
    const id = await ticketFor(t.jordan.id);
    const res = await sup.post(`/tickets/${id}/assign`, { assigneeId: t.riley.id });
    expect(res.status).toBe(200);
    expect(res.body.ticket.assignee.name).toBe("Riley");
    expect((await jordan.get(`/tickets/${id}`)).status).toBe(404);

    const timeline = await sup.get(`/tickets/${id}/timeline`);
    const reassigned = timeline.body.events.filter((e: { type: string }) => e.type === "assigned").at(-1);
    expect(reassigned).toMatchObject({ fromUser: { name: "Jordan" }, toUser: { name: "Riley" } });
  });

  it("lets a collaborator reply and change status, but not reassign", async () => {
    const id = await ticketFor(t.jordan.id);
    expect((await jordan.post(`/tickets/${id}/collaborators`, { userId: t.riley.id })).status).toBe(200);

    expect((await riley.post(`/tickets/${id}/status`, { to: "open" })).status).toBe(200);
    expect((await riley.post(`/tickets/${id}/replies`, { body: "Looking into it" })).status).toBe(201);
    expect((await riley.post(`/tickets/${id}/assign`, { assigneeId: t.riley.id })).status).toBe(403);
  });

  it("lets an agent claim an unassigned ticket, once", async () => {
    const id = await ticketFor(null);
    const res = await riley.post(`/tickets/${id}/claim`);
    expect(res.status).toBe(200);
    expect(res.body.ticket.assignee.name).toBe("Riley");
    expect((await jordan.post(`/tickets/${id}/claim`)).status).toBe(404); // no longer visible to Jordan
  });
});

describe("lifecycle over HTTP", () => {
  it("rejects an illegal move with a reason", async () => {
    const id = await ticketFor(t.jordan.id);
    const res = await jordan.post(`/tickets/${id}/status`, { to: "resolved" });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("A ticket can't move from New to Resolved. From New it can move to Open.");
  });

  it("only lets supervisors close, and only from Resolved", async () => {
    const id = await ticketFor(t.jordan.id);
    await jordan.post(`/tickets/${id}/status`, { to: "open" });

    const early = await sup.post(`/tickets/${id}/status`, { to: "closed" });
    expect(early.status).toBe(409);
    expect(early.body.error.message).toMatch(/Resolve it first/);

    await jordan.post(`/tickets/${id}/status`, { to: "resolved" });
    const byAgent = await jordan.post(`/tickets/${id}/status`, { to: "closed" });
    expect(byAgent.status).toBe(403);

    const closed = await sup.post(`/tickets/${id}/status`, { to: "closed" });
    expect(closed.status).toBe(200);
    expect(closed.body.ticket).toMatchObject({ status: "closed", allowedStatuses: ["open"] });
    expect(closed.body.ticket.reopenUntil).not.toBeNull();
  });

  it("pauses the clock in Pending and resumes it on a customer reply", async () => {
    const id = await ticketFor(t.jordan.id);
    await jordan.post(`/tickets/${id}/status`, { to: "open" });
    const pending = await jordan.post(`/tickets/${id}/status`, { to: "pending" });
    expect(pending.body.ticket.sla).toMatchObject({ health: "paused", dueAt: null });

    const res = await jordan.post(`/tickets/${id}/replies`, { body: "Still broken for me", fromCustomer: true });
    expect(res.status).toBe(201);
    expect(res.body.ticket.status).toBe("open");
    expect(res.body.ticket.sla.dueAt).not.toBeNull();
  });
});

describe("replies and the timeline", () => {
  it("lists replies in order with author and internal flag", async () => {
    const id = await ticketFor(t.jordan.id);
    await jordan.post(`/tickets/${id}/replies`, { body: "Hi Dana, we're on it." });
    await jordan.post(`/tickets/${id}/replies`, { body: "Probably the PDF worker.", isInternal: true });
    await jordan.post(`/tickets/${id}/replies`, { body: "Thanks!", fromCustomer: true });

    const res = await jordan.get(`/tickets/${id}/replies`);
    expect(res.body.replies.map((r: { body: string }) => r.body)).toEqual([
      "Hi Dana, we're on it.",
      "Probably the PDF worker.",
      "Thanks!",
    ]);
    expect(res.body.replies[1]).toMatchObject({ isInternal: true, author: { name: "Jordan" } });
    expect(res.body.replies[2]).toMatchObject({ authorType: "customer" });
  });

  it("refuses an internal customer reply", async () => {
    const id = await ticketFor(t.jordan.id);
    const res = await jordan.post(`/tickets/${id}/replies`, { body: "x", fromCustomer: true, isInternal: true });
    expect(res.status).toBe(422);
  });

  it("shows status changes with old and new status and who made them, and every reply", async () => {
    const id = await ticketFor(t.jordan.id);
    await jordan.post(`/tickets/${id}/status`, { to: "open" });
    await jordan.post(`/tickets/${id}/replies`, { body: "Internal thought", isInternal: true });

    const { body } = await sup.get(`/tickets/${id}/timeline`);
    const types = body.events.map((e: { type: string }) => e.type);
    expect(types).toEqual(["created", "assigned", "status_changed", "reply_added"]);
    expect(body.events[2]).toMatchObject({ from: "new", to: "open", actor: { name: "Jordan" } });
    expect(body.events[3].reply).toMatchObject({ body: "Internal thought", isInternal: true });
  });

  it("has no way to edit or delete history", async () => {
    const id = await ticketFor(t.jordan.id);
    expect((await sup.patch(`/tickets/${id}/timeline`, {})).status).toBe(404);
    expect((await sup.delete(`/tickets/${id}/replies`)).status).toBe(404);
  });
});

describe("archive and restore", () => {
  it("freezes an archived ticket until it is restored", async () => {
    const id = await ticketFor(t.jordan.id);
    const archived = await jordan.post(`/tickets/${id}/archive`);
    expect(archived.status).toBe(200);
    expect(archived.body.ticket.archivedAt).not.toBeNull();

    const edit = await jordan.patch(`/tickets/${id}`, { subject: "Changed" });
    expect(edit.status).toBe(403);
    expect(edit.body.error.message).toMatch(/archived/);

    expect((await jordan.post(`/tickets/${id}/restore`)).status).toBe(200);
    expect((await jordan.patch(`/tickets/${id}`, { subject: "Changed" })).status).toBe(200);
  });
});
