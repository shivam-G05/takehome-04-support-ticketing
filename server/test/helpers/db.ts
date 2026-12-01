/**
 * A real Postgres (PGlite: Postgres compiled to WebAssembly) running in-process,
 * with the app's own migrations applied. Triggers, enums, check constraints and
 * pg_trgm all behave as they do on Neon, and the tests need no Docker.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect } from "vitest";
import * as schema from "../../src/db/schema.js";
import type { Actor } from "../../src/domain/types.js";
import { HttpError } from "../../src/lib/http-error.js";
import type { Ctx, Database } from "../../src/services/context.js";

const migrationsFolder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../drizzle");

export async function createTestDb() {
  const client = new PGlite({ extensions: { pg_trgm } });
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder });

  const rows = await db
    .insert(schema.users)
    .values([
      { email: "sup@test.local", name: "Sam Supervisor", role: "supervisor", passwordHash: "x" },
      { email: "jordan@test.local", name: "Jordan", role: "agent", passwordHash: "x" },
      { email: "riley@test.local", name: "Riley", role: "agent", passwordHash: "x" },
    ])
    .returning({ id: schema.users.id, role: schema.users.role });
  const [supervisor, jordan, riley] = rows as [Actor, Actor, Actor];

  const database: Database = db;
  return {
    db: database,
    supervisor,
    jordan,
    riley,
    /** A service context: `actor` doing something at time `now`. */
    as: (actor: Actor, now: Date): Ctx => ({ db: database, actor, now }),
    close: () => client.close(),
  };
}

/**
 * Asserts that Postgres itself rejected a statement. Drizzle wraps driver
 * errors in "Failed query: …", with the database's message in `cause`.
 */
export async function expectDbError(promise: Promise<unknown>, message: RegExp) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error, "expected the database to reject the statement").toBeInstanceOf(Error);
  const cause = (error as Error).cause;
  expect(cause instanceof Error ? cause.message : String(error)).toMatch(message);
}

/** Asserts that a service call was refused with this status and a message containing `message`. */
export async function expectRefused(promise: Promise<unknown>, status: number, message: string | RegExp) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error, "expected the call to be refused").toBeInstanceOf(HttpError);
  const httpError = error as HttpError;
  expect(httpError.status).toBe(status);
  expect(httpError.message).toMatch(message);
}
