# Architecture

## What are the moving pieces, and how do they talk to each other?

There are three.

1. **The React client** (the client folder). Vite, TypeScript, React Router, TanStack Query and Tailwind. It's a single page app and it holds no business rules. Which buttons it shows on a ticket comes from the permissions and allowed next statuses that the API sends back with every ticket, and every queue filter, sort and page number goes to the server as is.

2. **The Express API** (the server folder). TypeScript, zod for validation, Drizzle for SQL. All the rules live here, in three layers. The domain folder is plain functions with no database: the status transition table and its refusal messages, the SLA clock maths, and one "can this user do this action on this ticket" function. The services folder is the write side (one function per action, each one a transaction that locks the ticket row, checks permission and the rule, updates, and appends a timeline event, with bulk actions looping over those) and the read side (ticket detail, the queue, alerts, dashboard). A visibility module holds the "who sees which tickets" rule as SQL for list queries. The current time is passed in rather than read inside, so the seed can replay nine weeks of history and tests can move time around. The routes folder is just HTTP: validate with zod, build the context, call a service, shape the JSON. Login is throttled per account, so five wrong passwords lock it for 10 minutes, and the helmet package adds security headers to every response. A queue folder starts pg boss, the job queue, in the same process once the API is listening. It has two workers, and the logic they run is in the services folder next to everything else, so it is tested the same way.

3. **Postgres.** It stores everything, and it also enforces the rules that have to hold no matter what code runs: foreign keys that restrict deletes on anything with history, check constraints, and triggers that make the timeline and replies append only. It also holds the job queue, because pg boss keeps its jobs in its own schema in this same database.

They talk over HTTP and JSON. The browser only ever calls its own origin. Anything under /api is forwarded to the Express app, by Vite's proxy in dev and by a Vercel rewrite in production, so the httpOnly session cookie is first party and I never had to set up CORS.

## Where does each piece run?

1. The client is a static build on Vercel. Its vercel.json sends /api paths to the Render service and everything else to index.html.
2. The API is a free web service on Render, set up from render.yaml at the repo root. It builds the TypeScript, runs the migrations on every start (they're idempotent and the free plan has no separate pre deploy step) and has a health check endpoint. The free plan sleeps after about 15 minutes idle, so the first request after that is slow. The queue worker lives inside this service, so it is asleep when the service is, and a small GitHub workflow calls the health check once an hour to wake it up.
3. The database is Postgres on Neon's free tier. The connection string lives only in Render's environment variables.

Live URLs: the app is on Vercel (SUBMISSION.md has the exact link) and the API runs on Render, with Vercel forwarding every api call to it.

Locally, docker compose runs Postgres 16, and I run the dev servers for the API and client separately. The tests need nothing installed at all, because they use PGlite, which is Postgres compiled to WebAssembly running inside the test process.

## What is the request path for one representative user action, end to end?

An agent is on ticket 42 (status Open) and clicks "Wait on customer (Pending)".

1. The ticket page's command hook sends a POST to the ticket's status endpoint with the target status "pending" in a JSON body. The session cookie goes along automatically.
2. In production, Vercel's rewrite forwards it to the API on Render.
3. Middleware refuses any write that isn't JSON. Then the auth middleware hashes the cookie token, looks up the session row joined to its user, and attaches the user to the request. No session or an expired one means 401.
4. The route validates the id and the body with zod (422 if bad) and calls the change status service with the database, the acting user and the current time.
5. The service opens a transaction and locks ticket 42 with SELECT FOR UPDATE, along with its collaborators, so two people acting at once are serialised.
6. It checks permissions. If the agent can't see the ticket at all, it's a 404. If they can see it but can't change status, a 403 with the reason. Then the transition table checks that Open to Pending is legal. An illegal move is a 409 with a sentence explaining why.
7. Moving to Pending pauses the clock: the time run so far is added to the elapsed counter, and the running since and due time columns are cleared. With no due time, the ticket drops out of alerts.
8. It updates the ticket row and inserts a status changed event (from open, to pending, by this agent), then commits.
9. The route answers with the ticket as it is now: fields, clock, permissions, allowed next statuses. The client puts that in its cache and invalidates the timeline, the queue lists, the alert count and the dashboard, so the nav badge updates too.

## A second path: the breach email, with nobody looking

This one is not started by a click. It is the job queue at work (decision 2).

1. When the API starts, or every 15 minutes while it is awake, pg boss hands a sweep job to the worker.
2. The sweep runs one query. It looks for tickets that are not archived, have a due time that passed more than an hour ago, and have no row yet in the notifications table for their current SLA cycle. A Pending or Resolved ticket has no due time, so it never matches.
3. For each one it puts an email job on the second queue. The queue allows only one waiting or running job per ticket and cycle, so a sweep that overlaps the last one adds nothing.
4. The email worker takes a job and looks at the ticket again, since it may have been resolved or archived in the meantime. If it is still breaching, the worker works out who to email, which is the assignee or else the supervisors.
5. It writes a row to the notifications table first, as a claim. If that row already exists, another run got there first and the worker stops. Then it sends the email through Resend with a link to the ticket.
6. If sending fails, the claim is deleted and the job throws. pg boss retries it later with a longer wait each time, up to five times.
7. Once a row exists, the ticket page shows a line in the response clock card saying who was emailed and when.

## What did you decide not to build, and why?

1. **A customer portal or inbound email.** Customers aren't users here. An agent logs the customer's reply on their behalf ("Log customer's reply"), and that's what moves a Pending ticket back to Open. It's the weakest part of the model, honestly, since it depends on the agent doing it.
2. **Business hours SLAs.** The clock runs on wall time. Business hours bring in timezones and holidays, which felt like a week of work on its own.
3. **Real time updates over websockets.** The badge, alerts list and dashboard poll every 60 seconds. Good enough for a queue.
4. **More kinds of email.** The queue could also send assignment emails, replies to customers, an at risk warning before a breach, or a daily summary for supervisors. I only built the breach email, since that is the one the brief's response time promise needs most. Alerts themselves still need no background job, because they are a query over the stored due time.
5. **Sign up, password reset, user management.** Users come from the seed.
6. **A shared types package.** The client and API deploy separately, so the client has its own small types file mirroring the API. That's a tradeoff I'm not thrilled about.
7. **A chart library.** One chart of eight bars is plain HTML.
8. **Streaming CSV.** The export is built in memory and capped at 5,000 rows, with a response header that says when it was cut off.
9. **Any of the stretch ideas.** All the time went into the ten required goals and their tests.
