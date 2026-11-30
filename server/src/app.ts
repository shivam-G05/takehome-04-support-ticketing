import cookieParser from "cookie-parser";
import express from "express";
import { pool } from "./db/client.js";
import { errorHandler, notFound, requireJsonForWrites } from "./middleware/errors.js";
import { authRouter } from "./routes/auth.js";

export function createApp() {
  const app = express();

  // Behind Render's proxy (and Vercel's rewrite): trust the first hop for req.ip / req.secure.
  app.set("trust proxy", 1);
  app.disable("x-powered-by");

  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());
  app.use("/api", requireJsonForWrites);

  app.get("/api/health", async (_req, res) => {
    await pool.query("select 1");
    res.json({ ok: true });
  });
  app.use("/api/auth", authRouter);

  app.use("/api", notFound);
  app.use(errorHandler);
  return app;
}
