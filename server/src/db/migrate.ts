import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db, pool } from "./client.js";

// Works from both src/db (tsx) and dist/db (compiled): migrations live in server/drizzle.
const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(here, "../../drizzle");

await migrate(db, { migrationsFolder });
console.log("Migrations applied.");
await pool.end();
