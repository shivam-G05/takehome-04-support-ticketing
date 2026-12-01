import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type * as schema from "../db/schema.js";
import type { Actor } from "../domain/types.js";

/**
 * Any Drizzle Postgres database or transaction: node-postgres in the app,
 * PGlite in the tests.
 */
export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;

/**
 * Who is acting, against which database, and at what time. `now` is passed in
 * rather than read from the clock so the seed script can replay weeks of
 * history and tests can move time forward.
 */
export type Ctx = { db: Database; actor: Actor; now: Date };
