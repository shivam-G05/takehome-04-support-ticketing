/**
 * The demo seed runs through the real services, so if any scripted step broke
 * a rule it would throw here. Also checks the showcase cases come out right.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { tickets, users } from "../../src/db/schema.js";
import type { Actor } from "../../src/domain/types.js";
import { seedDemoTickets } from "../../src/seed/demo-tickets.js";
import { listAlerts } from "../../src/services/alerts.js";
import { getDashboard } from "../../src/services/dashboard.js";
import { createTestDb } from "../helpers/db.js";

const NOW = new Date("2026-12-02T15:00:00Z");
let t: Awaited<ReturnType<typeof createTestDb>>;

beforeAll(async () => {
  t = await createTestDb();
  const extra = await t.db
    .insert(users)
    .values([
      { email: "sam@test.local", name: "Sam", role: "agent", passwordHash: "x" },
      { email: "taylor@test.local", name: "Taylor", role: "agent", passwordHash: "x" },
    ])
    .returning({ id: users.id, role: users.role });
  await seedDemoTickets(t.db, { supervisor: t.supervisor, agents: [t.jordan, t.riley, ...(extra as Actor[])] }, NOW);
}, 120_000);
afterAll(async () => {
  await t.close();
});

describe("demo seed", () => {
  it("creates tickets in every status, all through the services", async () => {
    const rows = await t.db.select({ status: tickets.status }).from(tickets);
    expect(rows.length).toBe(80 + 1 + 6);
    expect(new Set(rows.map((r) => r.status))).toEqual(new Set(["new", "open", "pending", "resolved", "closed"]));
  });

  it("puts the showcase cases on the alert list (and leaves out the acknowledged and pending ones)", async () => {
    const subjects = (await listAlerts(t.db, t.supervisor, NOW)).map((a) => a.subject);
    expect(subjects).toContain("Checkout returns 500 for EU customers");
    expect(subjects).toContain("SSO login loop after Okta update");
    expect(subjects).toContain("Password reset emails arrive hours late"); // acknowledged in cycle 1, back in cycle 2
    expect(subjects).not.toContain("Invoices missing the tax line");
    expect(subjects).not.toContain("Bulk import fails on row 1,200");
  });

  it("fills the eight-week chart", async () => {
    const d = await getDashboard(t.db, t.supervisor, NOW);
    expect(d.resolvedPerWeek.filter((w) => w.count > 0).length).toBeGreaterThanOrEqual(6);
    expect(d.headline.breaching).toBeGreaterThan(0);
  });
});
