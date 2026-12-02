import type { NextFunction, Request, Response } from "express";
import { SESSION_COOKIE } from "../config.js";
import { findSessionUser, type AuthUser } from "../auth/sessions.js";
import { HttpError } from "../lib/http-error.js";
import type { Database } from "../services/context.js";

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

/** Middleware that looks up the session cookie and attaches the user, or answers 401. */
export function requireAuth(db: Database) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    const user = typeof token === "string" && token ? await findSessionUser(db, token) : null;
    if (!user) throw new HttpError(401, "unauthenticated", "Please sign in.");
    req.user = user;
    next();
  };
}

/** The signed-in user. Only valid on routes behind requireAuth. */
export function currentUser(req: Request): AuthUser {
  if (!req.user) throw new HttpError(401, "unauthenticated", "Please sign in.");
  return req.user;
}
