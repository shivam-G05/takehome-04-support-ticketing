import type { ErrorRequestHandler, NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { HttpError } from "../lib/http-error.js";

/**
 * Defence in depth against CSRF (the main defence is the SameSite=Lax cookie):
 * a cross-site HTML form can't send application/json without a CORS preflight,
 * so every state-changing API request must declare a JSON body.
 */
export function requireJsonForWrites(req: Request, _res: Response, next: NextFunction) {
  const safe = req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS";
  if (!safe && !req.headers["content-type"]?.startsWith("application/json")) {
    throw new HttpError(415, "unsupported_media_type", "Requests must send a JSON body.");
  }
  next();
}

export function notFound(req: Request) {
  throw new HttpError(404, "not_found", `No route for ${req.method} ${req.originalUrl}.`);
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    return;
  }
  if (err instanceof ZodError) {
    const first = err.issues[0];
    const where = first?.path.length ? `${first.path.join(".")}: ` : "";
    res.status(422).json({
      error: {
        code: "validation_failed",
        message: `${where}${first?.message ?? "Invalid request."}`,
        details: err.flatten().fieldErrors,
      },
    });
    return;
  }
  // Malformed JSON from express.json()
  if (typeof err === "object" && err !== null && "type" in err && err.type === "entity.parse.failed") {
    res.status(400).json({ error: { code: "bad_json", message: "Request body is not valid JSON." } });
    return;
  }
  console.error(err);
  res.status(500).json({ error: { code: "internal", message: "Something went wrong on the server." } });
};
