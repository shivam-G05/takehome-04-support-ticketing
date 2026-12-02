/**
 * The real Express app on top of the PGlite test database, plus a way to make
 * requests as a given user (a real session row and cookie, as after login).
 */
import request from "supertest";
import { createApp } from "../../src/app.js";
import { createSession } from "../../src/auth/sessions.js";
import { SESSION_COOKIE } from "../../src/config.js";
import type { Actor } from "../../src/domain/types.js";
import { createTestDb } from "./db.js";

export async function createTestApp() {
  const t = await createTestDb();
  const app = createApp({ db: t.db, secureCookies: false });

  async function clientFor(actor: Actor) {
    const { token } = await createSession(t.db, actor.id);
    const cookie = `${SESSION_COOKIE}=${token}`;
    return {
      get: (path: string) => request(app).get(`/api${path}`).set("Cookie", cookie),
      post: (path: string, body: object = {}) => request(app).post(`/api${path}`).set("Cookie", cookie).send(body),
      patch: (path: string, body: object) => request(app).patch(`/api${path}`).set("Cookie", cookie).send(body),
      delete: (path: string) => request(app).delete(`/api${path}`).set("Cookie", cookie).send({}),
    };
  }

  return { ...t, app, clientFor };
}

export type TestApp = Awaited<ReturnType<typeof createTestApp>>;
export type Client = Awaited<ReturnType<TestApp["clientFor"]>>;
