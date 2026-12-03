/**
 * Demo users and, on an empty database, demo tickets with weeks of history.
 * Safe to re-run: users are updated in place; tickets are only added when
 * there are none (history is append-only, so to start over use db:reset).
 *
 * These are public demo credentials — they are listed in SUBMISSION.md.
 */
import { asc, count, sql } from "drizzle-orm";
import { hashPassword } from "../auth/passwords.js";
import { loadEnv } from "../config.js";
import { connect } from "../db/client.js";
import { tickets, users, type UserRole } from "../db/schema.js";
import type { Actor } from "../domain/types.js";
import { seedDemoTickets } from "./demo-tickets.js";

const DEMO_PASSWORD = "demo-password-2026";

const DEMO_USERS: { email: string; name: string; role: UserRole }[] = [
  { email: "supervisor@helpdesk.test", name: "Alex Morgan", role: "supervisor" },
  { email: "jordan@helpdesk.test", name: "Jordan Lee", role: "agent" },
  { email: "riley@helpdesk.test", name: "Riley Chen", role: "agent" },
  { email: "sam@helpdesk.test", name: "Sam Patel", role: "agent" },
  { email: "taylor@helpdesk.test", name: "Taylor Brooks", role: "agent" },
];

const { db, pool } = connect(loadEnv().DATABASE_URL);
const passwordHash = await hashPassword(DEMO_PASSWORD);

for (const u of DEMO_USERS) {
  await db
    .insert(users)
    .values({ ...u, passwordHash })
    .onConflictDoUpdate({
      target: users.email,
      set: {
        name: sql`excluded.name`,
        role: sql`excluded.role`,
        passwordHash: sql`excluded.password_hash`,
        // Re running the seed also unlocks the demo accounts.
        failedLogins: sql`0`,
        lockedUntil: sql`null`,
      },
    });
}
console.log(`Seeded ${DEMO_USERS.length} users.`);

const [existing] = await db.select({ n: count() }).from(tickets);
if ((existing?.n ?? 0) > 0) {
  console.log(`Skipped tickets: the database already has ${existing?.n}. Run db:reset first to start over.`);
} else {
  const all: Actor[] = await db.select({ id: users.id, role: users.role }).from(users).orderBy(asc(users.id));
  const supervisor = all.find((u) => u.role === "supervisor")!;
  const agents = all.filter((u) => u.role === "agent");
  const started = Date.now();
  await seedDemoTickets(db, { supervisor, agents }, new Date());
  const [created] = await db.select({ n: count() }).from(tickets);
  console.log(`Seeded ${created?.n} tickets in ${Math.round((Date.now() - started) / 1000)}s.`);
}

await pool.end();
