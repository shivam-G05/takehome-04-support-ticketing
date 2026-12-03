# Decisions

There are six decisions here, each a place where I had a real alternative and picked one. Two of them I reversed, decision 1 (the stack) and decision 2 (the job queue), and each of those says what changed my mind. They also lean on each other: decision 3, storing the SLA due time on the ticket, is what makes decision 2 possible, because the job queue only has to compare a stored time with the clock, and decisions 4 to 6 are the rules that keep that data trustworthy.

## Decision 1

**Stack: a separate Express API and a React client, both in TypeScript, on Postgres.**

**Context:** I had about a week and ten goals to cover, and the ticketing rules were the part I wanted to spend the time on, not the framework.

**Chose:** A React client built with Vite and hosted on Vercel, a Node and Express API hosted on Render, and Postgres on Neon. Each library has one job:

1. React and React Router for the screens and the routes.
2. Tailwind for styling.
3. TanStack Query for every API call on the client. It caches results, shows loading states and refreshes data after a change, so the alerts list and the dashboard stay current without me writing that by hand. Alerts refresh every minute.
4. Zod to check every request body and the environment variables. It is small and the error messages are readable.
5. Drizzle with the pg driver for Postgres. I describe the tables once in TypeScript, queries are checked against them, and it writes the migration files. It stays close to plain SQL, which I needed for the text search and for the triggers in decision 4.
6. bcryptjs for password hashes. I chose the pure JavaScript version so it installs on Windows and on Render with no native build.
7. A session cookie for login. The server stores only a hash of the session token and the cookie is httpOnly, so page scripts cannot read it and logging out really ends the session.
8. Vitest for tests, running on PGlite, which is real Postgres running in memory inside the test process. The tests check the real database rules, such as the triggers and the search, without Docker or a database server.

**Rejected:** A single Next.js app on Vercel, which was my first plan. One codebase and one deploy would have saved some time, but I would have spent the week learning the parts of Next I do not know well. I also considered a token kept in the browser instead of a cookie, and left it because any injected script can read it.

**Why:** React, React Router, Tailwind, Node and Zod are what I already know, so the time goes into the ticketing rules. A separate API also makes "the rules are enforced on the server" easy to show, because every action can be tried directly with curl.

**Cost:** Two deploys instead of one, and a cross site cookie problem, since the client and the API live on different hosts. I got around it by having Vercel forward everything under the api path to Render, so the browser only ever talks to one site and the login cookie behaves like an ordinary same site cookie. The learning cost I avoided with Next did not disappear entirely, because TanStack Query, Drizzle and pg boss were new to me. I picked each for a specific job.

**Reversal:** My first plan was Next.js as one app. I switched before writing any code, because I did not want to spend the week on the framework instead of the rules. The pg boss job queue arrived later and is decision 2.

## Decision 2

**A job queue on Postgres (pg boss), which I first said no to.**

**Context:** The brief needs alerts, a nav badge and a dashboard, and none of those need anything running on a schedule. Then I wanted an email an hour after a ticket breaches, and that has to be sent by something that is running when nobody has the page open.

**Chose:** pg boss, a queue library that keeps its jobs in a few tables in the same Postgres database, with the worker running inside the Express API on Render. There are two queues in the job queue.

1. A sweep job runs every 15 minutes, and once whenever the server wakes up. It looks for tickets that have been breaching for at least an hour and puts one email job per ticket on the second queue.
2. The email job looks at the ticket again, because it may have been resolved since, then claims that breach in a small notifications table and sends the breach email through Resend. It goes to the assignee, or to the supervisors if nobody is assigned. If the email provider is down the job fails, and pg boss retries it up to five times with a growing delay that starts at a minute.

Alerts, the nav badge and the dashboard remain plain queries over the stored due time from decision 3. The job queue is only for things that must happen while nobody has the app open.

**Rejected:** Three alternatives.

1. No queue at all. I built this first. A free GitHub schedule called a secret protected endpoint on the API every 10 minutes. It worked, but retries, duplicate protection and scheduling would all have been code I wrote and had to trust, and it needed a shared secret in two places.
2. BullMQ with Redis, the best known Node queue. It needs a Redis to host, and it polls constantly, which would eat the free limits on a hosted one.
3. A hosted queue such as QStash or Inngest. That means another account and key, and my jobs living with an outside company.

**Why:** Nothing new to host, because the jobs sit in the Neon database I already have and the worker is part of the API. Retries with backoff come with the library. I wanted two guards against a double breach email. The first is the queue policy on the email queue, set to exclusive, so only one job per breach can be waiting or running at a time. I found that out by trying it. A unique key alone did not stop duplicate jobs, and I saw a duplicate come back when I tested against a scratch schema on the real Neon database. The exclusive policy did stop them. The second guard is the notifications table, which lasts after a job has finished. A ticket that is reopened and breaches again is a new SLA cycle, so it gets a new breach email.

**Cost:** The worker only runs while Render is awake, and the free plan sleeps. A small GitHub workflow calls the health check once an hour and the server sweeps as soon as it starts, so overnight a breach email can be up to about an hour late. I kept it to once an hour on purpose. The worker polls every 30 seconds, which keeps the free Neon database awake too, and its compute hours are limited. The demo users have made up addresses and Resend only delivers to my own address until I own a domain, so a setting sends every email to one inbox and says who it was meant for. The sweep and email logic are plain functions, and the tests run them on PGlite with a fake mailer. I did not write automated tests for pg boss itself. I checked its behaviour by hand in that scratch schema, which I deleted afterwards.

**Reversal:** My first answer was no queue, and that was right for the ten required goals. It stopped being right when I wanted the email, which needs something that runs when nobody has the page open. A second thing changed during the work. The first deploy recorded breaches as emailed while no email key was set, because the fallback mailer only logs and the claim in the notifications table had already been written. That meant a breach could be marked as emailed when no email went out. The fix is that in production the job queue refuses to start without a key, so nothing can be recorded as sent unless it could actually be sent.

## Decision 3

**Store the SLA due time on the ticket.**

**Context:** The badge, the alerts list, the dashboard and the ticket page all ask "is this breaching?" all the time, and the response clock has to pause while a ticket waits on the customer.

**Chose:** The ticket keeps the seconds already used in this SLA cycle, when the clock started running, and the due time. Every status change updates them. Breaching just means the due time is in the past.

**Rejected:** Two alternatives. Recomputing elapsed time from the status history on every query would mean replaying history for every row in every list. A cron job that flags breached tickets would add a background job and a flag that can be stale, which matters on a free host that sleeps.

**Why:** With a stored due time, "is it breaching?" is one indexed comparison against now, and it needs no background job. Pausing for Pending becomes "add the time so far to the counter and clear the due time". Because a paused clock has no due time, Pending and Resolved tickets never show up as breaching. Decision 2 builds directly on this, since the sweep uses the same comparison shifted back by an hour.

**Cost:** The ticket now holds derived values that have to be kept in step with its status. That only stays correct because every change goes through the ticket service, which locks the ticket row and updates the status and the clock in one transaction. A new code path that changed status without touching the clock would quietly break alerts. The schema doc lists these columns.

## Decision 4

**History is append only in the database, not just in the code.**

**Context:** The brief says nothing in the history can be edited, including by supervisors, and I wanted that to stay true even if I later added a careless endpoint.

**Chose:** Postgres triggers that raise an error on UPDATE, DELETE and TRUNCATE of the ticket events and replies tables, foreign keys that restrict deletes on anything with history, and archiving instead of deleting for tickets.

**Rejected:** Just not exposing edit or delete endpoints. That is only a promise about the code as it stands today.

**Why:** The rule holds even if a future endpoint or a bug tries to break it. Replies are covered too, because they show up in the timeline. Tests run raw SQL against the timeline and check that it is refused.

**Cost:** Resetting the demo database means dropping and migrating, not truncating, because truncate is refused too. Schema changes are the documented limit of the triggers, since they work on rows and not on the table definition.

## Decision 5

**Bulk actions run one transaction per ticket.**

**Context:** A supervisor can select many tickets and act on all of them, and the brief wants a success or a refusal reason for each one.

**Chose:** The bulk endpoint loops over the selected tickets and calls the normal single ticket service for each, in its own transaction, and collects a result per ticket, either ok or refused with the reason. If one ticket throws something unexpected, that ticket is reported as failed with its transaction rolled back, and the batch carries on.

**Rejected:** Two alternatives. One transaction for the whole batch would roll everything back when a single ticket is refused, which is the opposite of per ticket results. Letting an unexpected error become a 500 was the other, and earlier tickets in the batch are already committed by then, so the response would hide what actually changed and a supervisor might retry tickets that already moved.

**Why:** Reusing the single ticket code means the refusal reasons are exactly the normal rules, with no second copy to drift out of sync.

**Cost:** A batch is not all or nothing, so a supervisor can end up with part of it applied and has to read the results to see which part. Each ticket takes its own lock and transaction, which is slower than one big update, and I accept that at this size.

## Decision 6

**Agents can see and claim unassigned tickets. Tickets you cannot see answer 404.**

**Context:** The brief says agents pick up tickets, but also limits what an agent can see and do, so I had to decide what an agent sees in the ticket queue and what to say when they ask for something outside it.

**Chose:** Agents see tickets they are assigned to or collaborate on, plus unassigned ones, and can claim an unassigned ticket for themselves. If an agent asks for a ticket outside that, the API answers 404, the same as for a ticket that does not exist. If they can see a ticket but cannot do the action, they get a 403 with the reason. Alerts use the same visibility, so an agent sees an urgent unassigned ticket that is about to breach, but only the assignee or a supervisor can acknowledge it.

**Rejected:** Two alternatives. Agents seeing only their own tickets would mean new tickets only move when a supervisor assigns them. Using 403 for both cases would have been simpler, but a 403 confirms that the ticket exists.

**Why:** Claiming unassigned tickets lets new work get picked up, and it does not break the rule that an agent cannot reassign a ticket away from themselves. With 404, existence does not leak: an agent probing ticket numbers learns nothing about tickets they are not allowed to see. The reason text is still shown for everything an agent can legitimately look at.

**Cost:** The visibility rule exists twice, once in TypeScript for a single ticket and once in SQL for the lists. A test compares the two ticket by ticket so they cannot drift. The 404 also means a mistyped number and a hidden ticket look identical to an agent, which can be a little confusing.
