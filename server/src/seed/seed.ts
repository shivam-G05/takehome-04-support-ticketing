/**
 * Demo users. Safe to re-run: existing users are updated in place.
 * (Tickets, replies and history are added to the seed in a later session.)
 *
 * These are public demo credentials — they are listed in SUBMISSION.md.
 */
import { sql } from "drizzle-orm";
import { hashPassword } from "../auth/passwords.js";
import { loadEnv } from "../config.js";
import { connect } from "../db/client.js";
import { users, type UserRole } from "../db/schema.js";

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
      set: { name: sql`excluded.name`, role: sql`excluded.role`, passwordHash: sql`excluded.password_hash` },
    });
}

console.log(`Seeded ${DEMO_USERS.length} users.`);
await pool.end();
