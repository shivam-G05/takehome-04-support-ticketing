/**
 * Read-only views across many tickets: SLA alerts and the dashboard.
 * Acknowledging an alert is a change to one ticket, so it lives in
 * routes/tickets.ts (POST /tickets/:id/acknowledge-alert).
 */
import { Router } from "express";
import type { AppDeps } from "../app.js";
import { currentUser, requireAuth } from "../middleware/auth.js";
import { countAlerts, listAlerts } from "../services/alerts.js";
import { getDashboard } from "../services/dashboard.js";

export function alertRoutes({ db }: AppDeps) {
  const router = Router();
  router.use(requireAuth(db));

  router.get("/", async (req, res) => {
    res.json({ items: await listAlerts(db, currentUser(req), new Date()) });
  });

  router.get("/count", async (req, res) => {
    res.json({ count: await countAlerts(db, currentUser(req), new Date()) });
  });

  return router;
}

export function dashboardRoutes({ db }: AppDeps) {
  const router = Router();
  router.use(requireAuth(db));

  router.get("/", async (req, res) => {
    res.json(await getDashboard(db, currentUser(req), new Date()));
  });

  return router;
}
