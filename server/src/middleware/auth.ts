import type { NextFunction, Request, Response } from "express";
import { SESSION_COOKIE } from "../config.js";
import { findSessionUser, type AuthUser } from "../auth/sessions.js";
import type { UserRole } from "../db/schema.js";
import { HttpError } from "../lib/http-error.js";

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const token: unknown = req.cookies?.[SESSION_COOKIE];
  const user = typeof token === "string" && token ? await findSessionUser(token) : null;
  if (!user) throw new HttpError(401, "unauthenticated", "Please sign in.");
  req.user = user;
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const user = currentUser(req);
    if (!roles.includes(user.role)) {
      throw new HttpError(403, "forbidden", `Only ${roles.join(" or ")}s can do this.`);
    }
    next();
  };
}

/** The signed-in user. Only valid on routes behind requireAuth. */
export function currentUser(req: Request): AuthUser {
  if (!req.user) throw new HttpError(401, "unauthenticated", "Please sign in.");
  return req.user;
}
