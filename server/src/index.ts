import { loadEnv } from "./config.js";
import { createApp } from "./app.js";
import { connect } from "./db/client.js";
import { consoleMailer, redirectingMailer, resendMailer } from "./lib/mailer.js";
import { startQueue, type RunningQueue } from "./queue/queue.js";

const env = loadEnv();
const { db } = connect(env.DATABASE_URL);

const server = createApp({ db, secureCookies: env.NODE_ENV === "production" }).listen(env.PORT, () => {
  console.log(`API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
});

// The queue starts after the API is listening. If it can't start, tickets still work and only emails stop.
let queue: RunningQueue | null = null;
if (env.QUEUE_ENABLED !== "true") {
  console.log("Job queue is switched off (QUEUE_ENABLED=false).");
} else if (env.NODE_ENV === "production" && !env.RESEND_API_KEY) {
  // Without a way to send, the queue would record breaches as emailed when no email went out.
  console.warn("RESEND_API_KEY is not set, so the job queue was not started and no breach emails will be sent.");
} else {
  const baseMailer = env.RESEND_API_KEY ? resendMailer(env.RESEND_API_KEY, env.MAIL_FROM) : consoleMailer;
  const mailer = env.MAIL_REDIRECT_TO ? redirectingMailer(baseMailer, env.MAIL_REDIRECT_TO) : baseMailer;
  startQueue({ connectionString: env.DATABASE_URL, db, mailer, appUrl: env.APP_URL })
    .then((q) => {
      queue = q;
      console.log("Job queue started.");
    })
    .catch((e) => console.error("Job queue failed to start:", e));
}

// Render sends SIGTERM on every deploy: let running jobs finish first.
process.on("SIGTERM", () => {
  server.close();
  void (queue?.stop() ?? Promise.resolve()).finally(() => process.exit(0));
});
