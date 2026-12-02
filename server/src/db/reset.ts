/**
 * Drops every table and re-runs the migrations: the only way to clear the
 * demo, because the timeline refuses DELETE and TRUNCATE by design. This is a
 * schema change (DDL), the documented limit of the append-only triggers.
 *
 *   npm run db:reset -- --yes        (then npm run seed)
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { loadEnv } from "../config.js";

if (!process.argv.includes("--yes")) {
  console.error("This deletes ALL data, history included. Re-run with --yes to confirm.");
  process.exit(1);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const pool = new pg.Pool({ connectionString: loadEnv().DATABASE_URL, max: 1 });
await pool.query("drop schema if exists drizzle cascade; drop schema public cascade; create schema public;");
await migrate(drizzle({ client: pool }), { migrationsFolder: path.resolve(here, "../../drizzle") });
console.log("Database reset: schema recreated and migrations applied.");
await pool.end();
