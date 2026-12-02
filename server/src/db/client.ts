import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Database } from "../services/context.js";
import * as schema from "./schema.js";

/** Opens a connection pool to the app's Postgres (Neon in production, Docker locally). */
export function connect(databaseUrl: string): { db: Database; pool: pg.Pool } {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 10 });
  return { db: drizzle({ client: pool, schema }), pool };
}
