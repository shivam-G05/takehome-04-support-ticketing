import { Router, type CookieOptions } from "express";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { isProduction, SESSION_COOKIE } from "../config.js";
import { DUMMY_HASH, verifyPassword } from "../auth/passwords.js";
import { createSession, deleteSession, toAuthUser } from "../auth/sessions.js";
import { db } from "../db/client.js";
import { users } from "../db/schema.js";
import { HttpError } from "../lib/http-error.js";
import { currentUser, requireAuth } from "../middleware/auth.js";

export const authRouter = Router();

const LoginBody = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

function cookieOptions(expires?: Date): CookieOptions {
  // SameSite=Lax works because the browser only ever talks to one origin:
  // Vite's proxy in dev, Vercel's /api rewrite in production.
  return { httpOnly: true, sameSite: "lax", secure: isProduction, path: "/", expires };
}

authRouter.post("/login", async (req, res) => {
  const { email, password } = LoginBody.parse(req.body);
  const user = await db.query.users.findFirst({ where: eq(users.email, email) });
  const passwordOk = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !passwordOk) {
    // Same message either way, so the endpoint doesn't reveal which emails exist.
    throw new HttpError(401, "invalid_credentials", "Email or password is incorrect.");
  }
  const { token, expiresAt } = await createSession(user.id);
  res.cookie(SESSION_COOKIE, token, cookieOptions(expiresAt));
  res.json({ user: toAuthUser(user) });
});

authRouter.post("/logout", async (req, res) => {
  const token: unknown = req.cookies?.[SESSION_COOKIE];
  if (typeof token === "string" && token) await deleteSession(token);
  res.clearCookie(SESSION_COOKIE, cookieOptions());
  res.status(204).end();
});

authRouter.get("/me", requireAuth, (req, res) => {
  res.json({ user: currentUser(req) });
});
