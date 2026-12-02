import { Router, type CookieOptions } from "express";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { SESSION_COOKIE } from "../config.js";
import { DUMMY_HASH, verifyPassword } from "../auth/passwords.js";
import { createSession, deleteSession, toAuthUser } from "../auth/sessions.js";
import { users } from "../db/schema.js";
import { HttpError } from "../lib/http-error.js";
import { currentUser, requireAuth } from "../middleware/auth.js";
import type { AppDeps } from "../app.js";

const LoginBody = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

export function authRoutes({ db, secureCookies }: AppDeps) {
  const router = Router();

  function cookieOptions(expires?: Date): CookieOptions {
    // SameSite=Lax works because the browser only ever talks to one origin:
    // Vite's proxy in dev, Vercel's /api rewrite in production.
    return { httpOnly: true, sameSite: "lax", secure: secureCookies, path: "/", expires };
  }

  router.post("/login", async (req, res) => {
    const { email, password } = LoginBody.parse(req.body);
    const user = await db.query.users.findFirst({ where: eq(users.email, email) });
    const passwordOk = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !passwordOk) {
      // Same message either way, so the endpoint doesn't reveal which emails exist.
      throw new HttpError(401, "invalid_credentials", "Email or password is incorrect.");
    }
    const { token, expiresAt } = await createSession(db, user.id);
    res.cookie(SESSION_COOKIE, token, cookieOptions(expiresAt));
    res.json({ user: toAuthUser(user) });
  });

  router.post("/logout", async (req, res) => {
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    if (typeof token === "string" && token) await deleteSession(db, token);
    res.clearCookie(SESSION_COOKIE, cookieOptions());
    res.status(204).end();
  });

  router.get("/me", requireAuth(db), (req, res) => {
    res.json({ user: currentUser(req) });
  });

  return router;
}
