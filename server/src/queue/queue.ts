/**
 * The job queue. pg-boss keeps its jobs in ordinary tables (a "pgboss" schema)
 * in the same Postgres database as the tickets, so there is nothing extra to
 * host: the worker runs inside the API process on Render.
 *
 * Two queues:
 *   sla-sweep     A schedule drops a job on it every 15 minutes (and one is sent
 *                 at startup). The worker looks for newly breached tickets and
 *                 puts one job per ticket on the email queue.
 *   breach-email  One job per breached ticket per SLA cycle. Retried with a
 *                 growing delay if the email provider is down.
 *
 * Polling is slow on purpose (30 seconds). Every poll is a query, and a free
 * Neon database only sleeps while it is left alone.
 */
import { PgBoss } from "pg-boss";
import type { Database } from "../services/context.js";
import { sendBreachEmail, sweepBreaches, type BreachEmailJob } from "../services/breach-emails.js";
import type { Mailer } from "../lib/mailer.js";

export const SWEEP_QUEUE = "sla-sweep";
export const EMAIL_QUEUE = "breach-email";

const SWEEP_CRON = "*/15 * * * *";
const POLL_SECONDS = 30;

export type RunningQueue = { stop(): Promise<void> };

export async function startQueue(opts: {
  connectionString: string;
  db: Database;
  mailer: Mailer;
  appUrl?: string;
}): Promise<RunningQueue> {
  const { db, mailer, appUrl } = opts;
  // Few connections: Neon's free tier has a small limit, and this queue is not busy.
  const boss = new PgBoss({ connectionString: opts.connectionString, max: 3 });
  boss.on("error", (e) => console.error("Queue error:", e));
  await boss.start();

  // "short": at most one sweep waiting, so the schedule and the startup sweep can't pile up.
  await boss.createQueue(SWEEP_QUEUE, { policy: "short" });
  // "exclusive": at most one queued or active email job per singleton key (one breach).
  await boss.createQueue(EMAIL_QUEUE, { policy: "exclusive", retryLimit: 5, retryDelay: 60, retryBackoff: true });

  const enqueueEmail = async (job: BreachEmailJob) => {
    // The queue policy keeps one live job per breach, so overlapping sweeps don't stack duplicates.
    // sendBreachEmail's claim is the second guard, and the one that lasts after a job finishes.
    await boss.send(EMAIL_QUEUE, job, { singletonKey: `${job.ticketId}:${job.slaCycle}` });
  };

  await boss.work(SWEEP_QUEUE, { pollingIntervalSeconds: POLL_SECONDS }, async () => {
    const { queued } = await sweepBreaches(db, enqueueEmail, new Date());
    if (queued.length > 0) console.log(`Queued ${queued.length} breach email(s).`);
  });

  await boss.work<BreachEmailJob>(EMAIL_QUEUE, { pollingIntervalSeconds: POLL_SECONDS }, async ([job]) => {
    if (!job) return;
    // Throwing here is how a job asks to be retried.
    const outcome = await sendBreachEmail(db, mailer, job.data, new Date(), appUrl);
    console.log(`Breach email for ticket ${job.data.ticketId}: ${outcome.status}`);
  });

  await boss.schedule(SWEEP_QUEUE, SWEEP_CRON);
  // A free Render server sleeps, so the schedule can have been missed. Sweep once when it wakes up.
  await boss.send(SWEEP_QUEUE, {});

  return { stop: () => boss.stop({ graceful: true, timeout: 10_000 }) };
}
