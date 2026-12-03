import { z } from "zod";

const EnvSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  PORT: z.coerce.number().int().positive().default(4000),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  // The job queue (pg-boss) keeps its jobs in this same database. It is on unless QUEUE_ENABLED=false.
  QUEUE_ENABLED: z.enum(["true", "false"]).default("true"),
  // Breach emails (all optional). Without RESEND_API_KEY the emails are only logged.
  RESEND_API_KEY: z.string().min(1).optional(),
  MAIL_FROM: z.string().default("Helpdesk <onboarding@resend.dev>"),
  APP_URL: z.string().url().optional(),
  // Demo: send every email to this one address instead of the real recipients.
  MAIL_REDIRECT_TO: z.string().email().optional(),
});

export type Env = z.infer<typeof EnvSchema>;

/**
 * Reads and checks the environment. Called by the entry points (server,
 * migrate, seed) rather than at import time, so tests can import the app
 * without a DATABASE_URL.
 */
export function loadEnv(): Env {
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment: ${problems}`);
  }
  return parsed.data;
}

export const SESSION_COOKIE = "sid";
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Wrong passwords allowed before an account is locked, and for how long. */
export const MAX_FAILED_LOGINS = 5;
export const LOCKOUT_MS = 10 * 60 * 1000;
