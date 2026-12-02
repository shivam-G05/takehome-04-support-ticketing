import { Router } from "express";
import { asc } from "drizzle-orm";
import type { AppDeps } from "../app.js";
import { users } from "../db/schema.js";
import { requireAuth } from "../middleware/auth.js";

/** The team directory, for assignee and collaborator pickers. No emails or hashes leave the server. */
export function userRoutes({ db }: AppDeps) {
  const router = Router();
  router.use(requireAuth(db));

  router.get("/", async (_req, res) => {
    const rows = await db
      .select({ id: users.id, name: users.name, role: users.role })
      .from(users)
      .orderBy(asc(users.name));
    res.json({ users: rows });
  });

  return router;
}
