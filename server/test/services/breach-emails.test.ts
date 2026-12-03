/**
 * Breach emails, as the two queue jobs: the sweep that finds breached tickets
 * and the per ticket send. Both are plain functions, so they run here against
 * the in-memory database with a fake mailer and a fake queue. (pg-boss itself
 * is the library's job to test.)
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "../../src/domain/types.js";
import { redirectingMailer, type Email, type Mailer } from "../../src/lib/mailer.js";
import { sendBreachEmail, sweepBreaches, type BreachEmailJob } from "../../src/services/breach-emails.js";
import { getTicketDetail } from "../../src/services/ticket-views.js";
import { archiveTicket, changeStatus, createTicket, type NewTicket } from "../../src/services/tickets.js";
import { createTestDb } from "../helpers/db.js";

const MIN = 60_000;
const HOUR = 60 * MIN;

function fakeMailer() {
  const sent: Email[] = [];
  let failNext = false;
  const mailer: Mailer = {
    async send(email) {
      if (failNext) {
        failNext = false;
        throw new Error("provider down");
      }
      sent.push(email);
    },
  };
  return { mailer, sent, failOnce: () => (failNext = true) };
}

describe("breach emails", () => {
  let t: Awaited<ReturnType<typeof createTestDb>>;
  // Each test uses its own stretch of time so earlier tickets don't get in the way.
  let base = new Date("2026-11-02T09:00:00Z").getTime();
  const nextWindow = () => (base += 30 * 24 * HOUR);

  beforeAll(async () => {
    t = await createTestDb();
  });
  afterAll(async () => {
    await t.close();
  });

  async function make(T0: number, assignee: Actor | null) {
    const ticket = await createTicket(t.as(t.supervisor, new Date(T0)), {
      subject: "urgent ticket",
      description: "x",
      requesterName: "C",
      requesterEmail: "c@example.com",
      priority: "urgent" as NewTicket["priority"], // 1h target: breaches at 1h, email from 2h
      category: "bug",
      assigneeId: assignee?.id ?? null,
    });
    return ticket.id;
  }

  /** Runs a sweep and returns the ids it queued, sending each job straight through like the worker would. */
  async function sweep(now: Date) {
    const queued: BreachEmailJob[] = [];
    await sweepBreaches(t.db, async (job) => void queued.push(job), now);
    return queued;
  }
  const ids = (jobs: BreachEmailJob[]) => jobs.map((j) => j.ticketId);

  it("queues a ticket only once it has been breached for an hour", async () => {
    const T0 = nextWindow();
    const id = await make(T0, t.jordan);
    expect(ids(await sweep(new Date(T0 + 90 * MIN)))).not.toContain(id); // breached, but only for 30 minutes
    expect(ids(await sweep(new Date(T0 + 2 * HOUR)))).toContain(id);
  });

  it("sends the email to the assignee, with a link, and only once", async () => {
    const T0 = nextWindow();
    const id = await make(T0, t.jordan);
    const m = fakeMailer();
    const job = { ticketId: id, slaCycle: 1 };
    const now = new Date(T0 + 2 * HOUR);

    const first = await sendBreachEmail(t.db, m.mailer, job, now, "https://app.example");
    expect(first).toEqual({ status: "sent", to: ["jordan@test.local"] });
    expect(m.sent[0]!.subject).toContain(`#${id}`);
    expect(m.sent[0]!.text).toContain(`https://app.example/tickets/${id}`);

    // The same job again (a duplicate or a retry after success) sends nothing, and later sweeps skip the ticket.
    expect(await sendBreachEmail(t.db, m.mailer, job, now)).toEqual({ status: "skipped", reason: "already emailed" });
    expect(m.sent).toHaveLength(1);
    expect(ids(await sweep(new Date(T0 + 5 * HOUR)))).not.toContain(id);
  });

  it("sends unassigned tickets to the supervisors", async () => {
    const T0 = nextWindow();
    const id = await make(T0, null);
    const outcome = await sendBreachEmail(t.db, fakeMailer().mailer, { ticketId: id, slaCycle: 1 }, new Date(T0 + 3 * HOUR));
    expect(outcome).toEqual({ status: "sent", to: ["sup@test.local"] });
  });

  it("skips Pending, Resolved and archived tickets, even from a job queued earlier", async () => {
    const T0 = nextWindow();
    const pending = await make(T0, t.jordan);
    await changeStatus(t.as(t.jordan, new Date(T0 + 5 * MIN)), pending, "open");
    await changeStatus(t.as(t.jordan, new Date(T0 + 10 * MIN)), pending, "pending");
    const resolved = await make(T0, t.jordan);
    await changeStatus(t.as(t.jordan, new Date(T0 + 5 * MIN)), resolved, "open");
    await changeStatus(t.as(t.jordan, new Date(T0 + 10 * MIN)), resolved, "resolved");
    const archived = await make(T0, t.jordan);
    await archiveTicket(t.as(t.supervisor, new Date(T0 + 5 * MIN)), archived);

    const now = new Date(T0 + 10 * HOUR);
    const queued = ids(await sweep(now));
    for (const id of [pending, resolved, archived]) {
      expect(queued).not.toContain(id);
      // A job that was already on the queue when the ticket changed is dropped by the second look.
      const m = fakeMailer();
      expect(await sendBreachEmail(t.db, m.mailer, { ticketId: id, slaCycle: 1 }, now)).toEqual({
        status: "skipped",
        reason: "no longer breaching",
      });
      expect(m.sent).toHaveLength(0);
    }
  });

  it("emails again after a reopen that breaches again", async () => {
    const T0 = nextWindow();
    const id = await make(T0, t.jordan);
    const m = fakeMailer();
    await changeStatus(t.as(t.jordan, new Date(T0 + 10 * MIN)), id, "open");
    expect((await sendBreachEmail(t.db, m.mailer, { ticketId: id, slaCycle: 1 }, new Date(T0 + 2 * HOUR))).status).toBe("sent");

    await changeStatus(t.as(t.jordan, new Date(T0 + 3 * HOUR)), id, "resolved");
    await changeStatus(t.as(t.jordan, new Date(T0 + 4 * HOUR)), id, "open"); // cycle 2, fresh 1h clock
    expect(ids(await sweep(new Date(T0 + 5 * HOUR)))).not.toContain(id); // breached for 0 minutes
    const jobs = await sweep(new Date(T0 + 6 * HOUR + MIN));
    expect(jobs).toContainEqual({ ticketId: id, slaCycle: 2 });
    expect((await sendBreachEmail(t.db, m.mailer, { ticketId: id, slaCycle: 2 }, new Date(T0 + 6 * HOUR + MIN))).status).toBe("sent");
    expect(m.sent).toHaveLength(2);
  });

  it("releases the claim when sending fails, so the queue's retry can send it", async () => {
    const T0 = nextWindow();
    const id = await make(T0, t.jordan);
    const m = fakeMailer();
    const job = { ticketId: id, slaCycle: 1 };
    const now = new Date(T0 + 2 * HOUR);

    m.failOnce();
    await expect(sendBreachEmail(t.db, m.mailer, job, now)).rejects.toThrow("provider down");
    expect(ids(await sweep(now))).toContain(id); // not marked as emailed
    expect((await sendBreachEmail(t.db, m.mailer, job, new Date(T0 + 2 * HOUR + MIN))).status).toBe("sent"); // the retry
    expect(m.sent).toHaveLength(1);
  });

  it("shows on the ticket detail that the email went out", async () => {
    const T0 = nextWindow();
    const id = await make(T0, t.jordan);
    const at = new Date(T0 + 2 * HOUR);
    expect((await getTicketDetail(t.as(t.supervisor, at), id)).breachEmail).toBeNull();
    await sendBreachEmail(t.db, fakeMailer().mailer, { ticketId: id, slaCycle: 1 }, at);
    const detail = await getTicketDetail(t.as(t.supervisor, at), id);
    expect(detail.breachEmail).toEqual({ sentAt: at, recipients: ["jordan@test.local"] });
  });
});

describe("redirectingMailer", () => {
  it("sends to the one demo inbox and says who it was meant for", async () => {
    const got: Email[] = [];
    const m = redirectingMailer({ send: async (e) => void got.push(e) }, "me@example.com");
    await m.send({ to: ["jordan@helpdesk.test"], subject: "S", text: "body" });
    expect(got).toEqual([
      { to: ["me@example.com"], subject: "S", text: expect.stringContaining("meant for jordan@helpdesk.test") },
    ]);
  });
});
