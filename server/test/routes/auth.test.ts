/**
 * Login lockout and security headers, over real HTTP against the PGlite database.
 */
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "../../src/auth/passwords.js";
import { MAX_FAILED_LOGINS } from "../../src/config.js";
import { users } from "../../src/db/schema.js";
import { createTestApp, type TestApp } from "../helpers/api.js";

describe("login lockout", () => {
  let t: TestApp;
  const PASSWORD = "correct horse battery";

  beforeAll(async () => {
    t = await createTestApp();
    const passwordHash = await hashPassword(PASSWORD);
    await t.db.update(users).set({ passwordHash }).where(eq(users.email, "jordan@test.local"));
    await t.db.update(users).set({ passwordHash }).where(eq(users.email, "riley@test.local"));
  });
  afterAll(async () => {
    await t.close();
  });

  const login = (email: string, password: string) =>
    request(t.app).post("/api/auth/login").send({ email, password });
  const state = async (email: string) =>
    (await t.db.select().from(users).where(eq(users.email, email)))[0]!;

  it("locks the account after too many wrong passwords, even for the right password", async () => {
    for (let i = 0; i < MAX_FAILED_LOGINS; i++) {
      expect((await login("jordan@test.local", "wrong")).status).toBe(401);
    }
    const locked = await login("jordan@test.local", PASSWORD);
    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe("account_locked");
    expect(locked.body.error.message).toMatch(/try again in \d+ minute/);
    expect(Number(locked.headers["retry-after"])).toBeGreaterThan(0);
    expect(locked.headers["set-cookie"]).toBeUndefined();
  });

  it("lets the user in again once the lock has expired, and clears the counters", async () => {
    await t.db.update(users).set({ lockedUntil: new Date(Date.now() - 1000) }).where(eq(users.email, "jordan@test.local"));
    const ok = await login("jordan@test.local", PASSWORD);
    expect(ok.status).toBe(200);
    const row = await state("jordan@test.local");
    expect(row.failedLogins).toBe(0);
    expect(row.lockedUntil).toBeNull();
  });

  it("counts only wrong passwords since the last good login", async () => {
    for (let i = 0; i < MAX_FAILED_LOGINS - 1; i++) await login("riley@test.local", "wrong");
    expect((await login("riley@test.local", PASSWORD)).status).toBe(200); // resets the count
    for (let i = 0; i < MAX_FAILED_LOGINS - 1; i++) await login("riley@test.local", "wrong");
    expect((await login("riley@test.local", PASSWORD)).status).toBe(200); // still not locked
  });

  it("answers an unknown email exactly like a wrong password", async () => {
    const res = await login("nobody@test.local", "whatever");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("invalid_credentials");
  });

  it("sets security headers", async () => {
    const res = await request(t.app).get("/api/health");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBeDefined();
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });
});
