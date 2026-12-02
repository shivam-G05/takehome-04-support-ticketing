/**
 * The queue: search, filters, sorting, pagination, "my tickets", bulk actions
 * and CSV export — all done by the server.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csvCell } from "../../src/lib/csv.js";
import type { Actor } from "../../src/domain/types.js";
import {
  addCollaborator,
  archiveTicket,
  changeStatus,
  createTicket,
  type NewTicket,
} from "../../src/services/tickets.js";
import { createTestApp, type Client, type TestApp } from "../helpers/api.js";

let t: TestApp;
let sup: Client;
let jordan: Client;
let riley: Client;

const T0 = new Date("2026-11-02T09:00:00Z");
const at = (hours: number) => new Date(T0.getTime() + hours * 3600_000);

/** Ticket ids by a short name, so assertions read like the setup. */
const ids: Record<string, number> = {};

async function make(name: string, hour: number, overrides: Partial<NewTicket> & { by?: Actor } = {}) {
  const { by = t.supervisor, ...fields } = overrides;
  const ticket = await createTicket(t.as(by, at(hour)), {
    subject: `Ticket ${name}`,
    description: "Something is wrong.",
    requesterName: "Customer",
    requesterEmail: "customer@example.com",
    priority: "normal",
    category: "other",
    ...fields,
  });
  ids[name] = ticket.id;
  return ticket.id;
}

type ListBody = { items: { id: number; subject: string; priority: string }[]; total: number; page: number; pageSize: number };
const list = async (client: Client, query = "") => (await client.get(`/tickets?${query}`)).body as ListBody;
const idsOf = (body: ListBody) => body.items.map((i) => i.id);
const named = (...names: string[]) => names.map((n) => ids[n]!);

beforeAll(async () => {
  t = await createTestApp();
  sup = await t.clientFor(t.supervisor);
  jordan = await t.clientFor(t.jordan);
  riley = await t.clientFor(t.riley);

  await make("refund", 1, { subject: "Refund request for March", category: "billing", priority: "high", assigneeId: t.jordan.id });
  await make("login", 2, { subject: "Cannot log in", description: "Password reset email never arrives", category: "account", priority: "urgent", assigneeId: t.riley.id });
  await make("unassigned", 3, { subject: "How do I export to Excel?", category: "how_to", priority: "low" });
  await make("shared", 4, { subject: "Crash on 50% zoom", category: "bug", assigneeId: t.riley.id });
  await addCollaborator(t.as(t.riley, at(4.5)), ids.shared!, t.jordan.id);
  await make("archived", 5, { subject: "Duplicate of refund", category: "billing", assigneeId: t.jordan.id });
  await archiveTicket(t.as(t.jordan, at(5.5)), ids.archived!);
  await changeStatus(t.as(t.jordan, at(6)), ids.refund!, "open");
});
afterAll(async () => {
  await t.close();
});

describe("who sees what", () => {
  it("supervisors see the whole (non-archived) queue", async () => {
    expect(idsOf(await list(sup)).sort()).toEqual(named("refund", "login", "unassigned", "shared").sort());
  });

  it("agents see their own, shared and unassigned tickets — and the list agrees with the single-ticket rule", async () => {
    const visible = idsOf(await list(jordan, "pageSize=100"));
    expect(visible.sort()).toEqual(named("refund", "unassigned", "shared").sort());

    for (const id of Object.values(ids)) {
      const single = await jordan.get(`/tickets/${id}`);
      const expectVisible = visible.includes(id) || id === ids.archived; // archived is visible, just not listed
      expect(single.status, `ticket ${id}`).toBe(expectVisible ? 200 : 404);
    }
  });

  it("'my tickets' lists tickets I'm assigned to or collaborate on, not unassigned ones", async () => {
    expect(idsOf(await list(jordan, "scope=mine")).sort()).toEqual(named("refund", "shared").sort());
    expect(idsOf(await list(riley, "scope=mine")).sort()).toEqual(named("login", "shared").sort());
  });
});

describe("search and filters", () => {
  it("matches partial words in subject or description, case-insensitively", async () => {
    expect(idsOf(await list(sup, "q=REFUN"))).toEqual(named("refund"));
    expect(idsOf(await list(sup, "q=reset email"))).toEqual(named("login"));
  });

  it("treats % and _ in the search box literally", async () => {
    expect(idsOf(await list(sup, `q=${encodeURIComponent("50%")}`))).toEqual(named("shared"));
    expect(idsOf(await list(sup, `q=${encodeURIComponent("%")}`))).toEqual(named("shared"));
  });

  it("filters by status, priority, category and assignee (combinable, multi-valued)", async () => {
    expect(idsOf(await list(sup, "status=open"))).toEqual(named("refund"));
    expect(idsOf(await list(sup, "priority=urgent,high")).sort()).toEqual(named("refund", "login").sort());
    expect(idsOf(await list(sup, "category=billing&category=bug")).sort()).toEqual(named("refund", "shared").sort());
    expect(idsOf(await list(sup, "assignee=none"))).toEqual(named("unassigned"));
    expect(idsOf(await list(sup, `assignee=${t.riley.id}&category=account`))).toEqual(named("login"));
    expect(idsOf(await list(jordan, "assignee=me"))).toEqual(named("refund"));
  });

  it("shows archived tickets only when asked", async () => {
    expect(idsOf(await list(sup, "archived=only"))).toEqual(named("archived"));
  });

  it("rejects an unknown filter value with a 422", async () => {
    const res = await sup.get("/tickets?status=lost");
    expect(res.status).toBe(422);
  });
});

describe("sorting and pagination", () => {
  it("sorts by priority (urgent first), created date, or last update", async () => {
    expect((await list(sup, "sort=priority")).items.map((i) => i.priority)).toEqual(["urgent", "high", "normal", "low"]);
    expect(idsOf(await list(sup, "sort=created&dir=asc"))).toEqual(named("refund", "login", "unassigned", "shared"));
    expect(idsOf(await list(sup, "sort=updated"))[0]).toBe(ids.refund); // changed status last
  });

  it("pages without overlap and reports the total number of matches", async () => {
    const p1 = await list(sup, "sort=created&pageSize=3&page=1");
    const p2 = await list(sup, "sort=created&pageSize=3&page=2");
    expect(p1).toMatchObject({ total: 4, page: 1, pageSize: 3 });
    expect(p1.items).toHaveLength(3);
    expect(p2.items).toHaveLength(1);
    expect(new Set([...idsOf(p1), ...idsOf(p2)]).size).toBe(4);
  });
});

describe("bulk actions", () => {
  it("reports per ticket what succeeded and what was refused, without failing the batch", async () => {
    const resolved = await make("bulk-resolved", 10, { assigneeId: t.jordan.id });
    await changeStatus(t.as(t.jordan, at(11)), resolved, "open");
    await changeStatus(t.as(t.jordan, at(12)), resolved, "resolved");
    const stillOpen = ids.refund!;

    const res = await sup.post("/tickets/bulk", { action: "close", ticketIds: [resolved, stillOpen, 999_999] });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ succeeded: 1, failed: 2 });
    expect(res.body.results).toEqual([
      { ticketId: resolved, ok: true },
      { ticketId: stillOpen, ok: false, reason: "Only Resolved tickets can be closed; this one is Open. Resolve it first." },
      { ticketId: 999_999, ok: false, reason: "Ticket #999999 was not found." },
    ]);
  });

  it("bulk-reassigns, refusing tickets already with that agent", async () => {
    const a = await make("bulk-a", 13, { assigneeId: t.jordan.id });
    const b = await make("bulk-b", 14, { assigneeId: t.riley.id });
    const res = await sup.post("/tickets/bulk", { action: "assign", ticketIds: [a, b], assigneeId: t.riley.id });
    expect(res.body.results).toEqual([
      { ticketId: a, ok: true },
      { ticketId: b, ok: false, reason: `Ticket #${b} is already assigned to Riley.` },
    ]);
  });

  it("refuses each ticket for an agent, with the reason", async () => {
    const res = await jordan.post("/tickets/bulk", { action: "assign", ticketIds: [ids.refund], assigneeId: t.riley.id });
    expect(res.body.results).toEqual([{ ticketId: ids.refund, ok: false, reason: "Only supervisors can reassign tickets." }]);
  });

  it("validates the request itself", async () => {
    expect((await sup.post("/tickets/bulk", { action: "close", ticketIds: [] })).status).toBe(422);
    expect((await sup.post("/tickets/bulk", { action: "delete", ticketIds: [1] })).status).toBe(422);
  });
});

describe("CSV export", () => {
  it("exports exactly the filtered queue, with a download filename", async () => {
    const query = "category=billing,bug&sort=created&dir=asc";
    const res = await sup.get(`/tickets/export.csv?${query}`);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/text\/csv/);
    expect(res.headers["content-disposition"]).toMatch(/attachment; filename="tickets-\d+\.csv"/);

    const lines = res.text.trim().split("\r\n");
    expect(lines[0]).toMatch(/^id,subject,status,priority/);
    const exported = lines.slice(1).map((l) => Number(l.split(",")[0]));
    const listed = await list(sup, `${query}&pageSize=100`);
    expect(exported).toEqual(idsOf(listed));
  });

  it("only exports what the caller can see", async () => {
    const res = await jordan.get("/tickets/export.csv");
    const exported = res.text.trim().split("\r\n").slice(1).map((l) => Number(l.split(",")[0]));
    expect(exported).not.toContain(ids.login);
  });

  it("quotes cells and defuses spreadsheet formulas", () => {
    expect(csvCell('He said "hi", then left')).toBe('"He said ""hi"", then left"');
    expect(csvCell("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(csvCell("-1")).toBe("'-1");
    expect(csvCell(-1)).toBe("-1");
    expect(csvCell(null)).toBe("");
  });
});

describe("alerts and dashboard over HTTP", () => {
  it("require a session", async () => {
    const { default: request } = await import("supertest");
    expect((await request(t.app).get("/api/alerts/count")).status).toBe(401);
    expect((await request(t.app).get("/api/dashboard")).status).toBe(401);
  });

  it("answer with the alert count, the alert list and the dashboard", async () => {
    // The fixtures were created in Nov 2026 with real targets, so by the real clock they are all breached.
    const count = (await sup.get("/alerts/count")).body.count as number;
    const alerts = (await sup.get("/alerts")).body.items as { id: number; canAcknowledge: boolean }[];
    expect(alerts.length).toBe(count);
    expect(alerts.every((a) => a.canAcknowledge)).toBe(true);

    const dashboard = await sup.get("/dashboard");
    expect(dashboard.status).toBe(200);
    expect(dashboard.body.resolvedPerWeek).toHaveLength(8);
    expect(Object.keys(dashboard.body.headline)).toEqual(["open", "pending", "resolvedThisWeek", "breaching", "atRisk"]);
  });
});
