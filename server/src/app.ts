import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import { sql } from "drizzle-orm";
import { errorHandler, notFound, requireJsonForWrites } from "./middleware/errors.js";
import { authRoutes } from "./routes/auth.js";
import { alertRoutes, dashboardRoutes } from "./routes/insights.js";
import { ticketRoutes } from "./routes/tickets.js";
import { userRoutes } from "./routes/users.js";
import type { Database } from "./services/context.js";

export type AppDeps = {
  /** node-postgres in production, PGlite in the route tests. */
  db: Database;
  /** Only over HTTPS (production). Local dev and tests run over plain HTTP. */
  secureCookies: boolean;
};

export function createApp(deps: AppDeps) {
  const app = express();

  // Behind Render's proxy (and Vercel's rewrite): trust the first hop for req.ip / req.secure.
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  // Security headers (no sniffing, no framing, a strict policy). The API only returns JSON and CSV.
  app.use(helmet());

  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());
  app.use("/api", requireJsonForWrites);

  app.get("/api/health", async (_req, res) => {
    await deps.db.execute(sql`select 1`);
    res.json({ ok: true });
  });
  app.use("/api/auth", authRoutes(deps));
  app.use("/api/users", userRoutes(deps));
  app.use("/api/tickets", ticketRoutes(deps));
  app.use("/api/alerts", alertRoutes(deps));
  app.use("/api/dashboard", dashboardRoutes(deps));

  app.use("/api", notFound);
  app.use(errorHandler);
  return app;
}
