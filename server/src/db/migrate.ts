import path from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { loadEnv } from "../config.js";

// Works from both src/db (tsx) and dist/db (compiled): migrations live in server/drizzle.
const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(here, "../../drizzle");

const pool = new pg.Pool({ connectionString: loadEnv().DATABASE_URL, max: 1 });
await migrate(drizzle({ client: pool }), { migrationsFolder });
console.log("Migrations applied.");
await pool.end();
