# Decisions

These are the calls where there was a real alternative and I picked one. Two of them I later reversed (1 and 10), and each says what changed my mind.

## Decision 1

**Stack: a separate Express API and a React client, both in TypeScript, on Postgres.**

**Chose:** React with React Router and Tailwind on the client, built with Vite and hosted on Vercel. Node with Express on the server, hosted on Render. Postgres on Neon.

**Rejected:** One Next.js app on Vercel, which was my first plan.

**Why:** React, React Router, Tailwind, Node and Zod are what I already know, so I picked the stack where I would spend my time on the ticketing rules instead of on the framework. I use Zod to check every request body and the environment variables because it is small and gives readable error messages.

A few pieces were new to me, and I picked them for a specific job:

1. TanStack Query handles every API call on the client. It caches results, shows loading states and refreshes data after a change, so the alerts list and the dashboard stay current without me writing that by hand. The alerts refresh every minute.
2. Drizzle with the pg driver talks to Postgres. I describe the tables once in TypeScript and the queries are checked against them, and it writes the migration files for me. It stays close to plain SQL, which I needed for the text search and the triggers that stop history being edited.
3. bcryptjs hashes passwords. I chose the pure JavaScript version so it installs on Windows and on Render without any native build.
4. Login uses a session cookie instead of a token in the browser. The server keeps only a hash of the session token in the database and the cookie is httpOnly, so page scripts can't read it, and logging out actually ends the session.
5. Vitest runs the tests, and they run against PGlite, which is a real Postgres running in memory inside the test process. That way the tests check the real database rules, like the triggers and the search, without needing Docker or a database server running.

A separate API also makes "the rules are enforced on the server" easy to show, since every action can be tried directly with curl.

**Later reversed:** My first plan was Next.js as a single app, one codebase and one deploy, to save time. I switched before writing any code because I didn't want to spend the week learning the parts of Next I don't know well. The cost is two deploys and a cross site cookie problem, which is decision 2.

## Decision 2

**Vercel forwards the API path to Render.**

**Chose:** The client's vercel.json rewrites everything under /api to the Render service, so the browser only ever talks to one origin and the session cookie is a plain first party cookie with SameSite set to Lax.

**Rejected:** Calling Render directly with a cross site cookie (SameSite None), which Safari blocks and Chrome is moving towards blocking. Also rejected a token in localStorage, which any injected script can read.

**Why:** It's the only option I found that keeps an httpOnly cookie working in every browser with no CORS setup. Vite's dev proxy does the same thing locally, so dev and production behave the same way.

## Decision 3

**Store the SLA due time on the ticket.**

**Chose:** The ticket keeps the seconds already used in this cycle, when the clock started running, and the due time. Every status change updates them. Breaching just means the due time is in the past.

**Rejected:** Recomputing elapsed time from the status history on every query. Also rejected a cron job that flags breached tickets.

**Why:** The badge, the alerts list, the dashboard and the ticket page all ask "is this breaching?" all the time. With a stored due time that's one indexed comparison against now, and no background job, which matters on a free host that sleeps. Pausing for Pending becomes "add the time so far to the counter and clear the due time".

## Decision 4

**Alert acknowledgements are keyed by SLA cycle.**

**Chose:** An alert acks table whose primary key is the ticket plus its SLA cycle number. Reopening a ticket bumps the cycle.

**Rejected:** An acknowledged flag on the ticket that has to be reset on reopen.

**Why:** The brief says an acknowledged alert has to come back if the ticket is reopened and breaches again. With the cycle in the key, the old ack simply stops matching. There's no reset step for me to forget. A side effect I chose deliberately: an ack covers the whole cycle, so acknowledging an "at risk" alert also silences the later "breached" state of the same cycle. The dashboard's breaching count ignores acks, so leadership still sees every breach.

## Decision 5

**History is append only in the database, not just in the code.**

**Chose:** Postgres triggers that raise an error on UPDATE, DELETE and TRUNCATE of the ticket events and replies tables, foreign keys that restrict deletes on anything with history, and archive instead of delete for tickets.

**Rejected:** Just not exposing edit or delete endpoints.

**Why:** "Nothing can be edited, including by supervisors" should hold even if a future endpoint or a bug tries. Replies are covered too because they show up in the timeline. There are tests that run raw SQL against the timeline and check it gets refused. The downside is that resetting the demo database means dropping and migrating, not truncating.

## Decision 6

**Bulk actions run one transaction per ticket.**

**Chose:** The bulk endpoint loops over the selected tickets and calls the normal single ticket service for each, in its own transaction, and collects a result per ticket (ok, or refused with the reason). If one ticket throws something unexpected, that ticket is reported as failed and the batch carries on.

**Rejected:** One transaction for the whole batch, where a single refusal rolls everything back. Also rejected letting an unexpected error become a 500.

**Why:** The brief wants per ticket success and refusal reasons. Reusing the single ticket code means the refusal reasons are exactly the normal rules, with no second copy to drift out of sync. And since earlier tickets are already committed, a 500 halfway through would hide what actually changed.

## Decision 7

**The SLA clock adds up across Pending, and resets on reopen.**

**Chose:** The clock counts time spent in New and Open within one cycle, pauses in Pending, stops at Resolved and Closed. A reopen starts a new cycle with a fresh clock. Targets are 1h urgent, 4h high, 24h normal, 72h low, and "at risk" means inside the last quarter of the target. A paused clock never alerts.

**Rejected:** A first response timer that stops at the first agent reply. Also rejected keeping tickets in the alert list after they've been moved to Pending.

**Why:** The brief says a customer reply "resumes" the clock, which reads to me as time adding up rather than restarting, and that a reopened ticket can breach "again", which needs a fresh clock per cycle. On Pending: the whole point is that the clock shouldn't run against the agent while they wait on the customer, so alerting there would ask them to act on something only the customer can move.

## Decision 8

**Only Resolved tickets can be closed, and only by a supervisor.**

**Chose:** Closed is only reachable from Resolved. Whether you may close (supervisors only) is a permission, whether the ticket can be closed is a lifecycle rule, and they give different messages. Reopening a closed ticket is allowed for 7 days after closing.

**Rejected:** Letting supervisors close from any status.

**Why:** The brief lists the lifecycle as a sequence and says any other move must be refused. It also makes bulk close meaningful: tickets that aren't resolved come back with "Resolve it first" instead of quietly skipping steps. On the ticket page I still offer illegal moves in an "Other move" dropdown so the server's refusal is visible, rather than hiding them and making the rule invisible.

## Decision 9

**Agents can see and claim unassigned tickets. Tickets you can't see answer 404.**

**Chose:** Agents see tickets they're assigned to or collaborate on, plus unassigned ones, and can claim an unassigned ticket for themselves. If an agent asks for a ticket outside that, the API says it doesn't exist. If they can see it but can't do the action, they get a 403 with a reason.

**Rejected:** Agents only seeing their own tickets. And 403 for both cases.

**Why:** Otherwise new tickets only move when a supervisor assigns them, and the brief says agents "pick up tickets". Claiming doesn't break "can't reassign away from themselves". The 404 is because a 403 confirms the ticket exists. Alerts use the same visibility, so an agent sees an urgent unassigned ticket that's about to breach, but only the assignee or a supervisor can acknowledge it.

## Decision 10

**No chart library for the dashboard.**

**Chose:** The eight week chart and the status bars are plain HTML and CSS columns.

**Rejected:** Recharts.

**Why:** It's one series of eight bars. A few dozen lines of markup with a hover title and a table view beats adding a dependency and learning its API for one chart.

**Later reversed:** My plan and my first SUBMISSION draft listed Recharts for the dashboard. When I actually got to the dashboard and saw how small the chart was, I dropped it.

## Decision 11

**Search uses trigram matching, not full text search.**

**Chose:** A generated lowercase column of subject plus description, with a trigram GIN index, queried with ILIKE.

**Rejected:** Postgres full text search.

**Why:** People type partial words into a search box ("refun"), and full text search only matches whole stemmed words. Trigram is simpler to explain and fast enough at this size. The queue list and the CSV export share one query builder, so the export is exactly the filtered queue on screen.

## Decision 12

**Database tests run on PGlite, and the database is passed into the app.**

**Chose:** Integration and HTTP tests run against PGlite (real Postgres compiled to WebAssembly) inside the test process, with the app's own migrations applied. To make that work, the app takes its database as an argument when it's created instead of importing a global connection.

**Rejected:** A Docker Postgres for tests, or mocking the database.

**Why:** The rules I most need to prove live in the database (the triggers, check constraints, restricted deletes), so a mock proves nothing. PGlite starts in about a second and needs nothing installed. Docker is still the local dev database. The limit is that PGlite is one connection, so I can't test two people racing on the same ticket. The row lock is there but untested.

## Decision 13

**Demo data is written through the real services with a simulated clock.**

**Chose:** The seed calls the same service functions the API uses, with a moving "now". Each ticket has a planned lifecycle and a step only runs if it lands before the real current time, so old tickets end up resolved or closed and newer ones stop part way. A handful of hand written tickets cover the specific cases in the brief.

**Rejected:** Inserting rows directly with chosen statuses and timestamps.

**Why:** Direct inserts would give timelines and clock columns the rules never produced. Going through the services also tests them: the seed test fails if any scripted step is illegal.

## Decision 14

**My own session auth.**

**Chose:** bcrypt password hashes, a random session token stored hashed in a sessions table, sent as an httpOnly cookie.

**Rejected:** JWTs, or a hosted auth service.

**Why:** It's a small amount of code that I can explain line by line. A session can be revoked by deleting a row, and the role checks stay in my code where the rest of the rules are.
