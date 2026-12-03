# Architecture

This is a support ticketing app with three parts that matter: a React client, an Express API and a Postgres database, plus a small job queue that lives inside the API and the database. The one idea behind the whole design is that every rule is enforced on the server or in Postgres, and the client is thin. The client shows what the API says it may show and never decides anything itself. If you only have two minutes, read the request path section, then the list of what I did not build.

## What are the moving pieces, and how do they talk to each other?

There are five pieces, plus a few concerns that cut across them. The answer to the second half of the question is at the end: HTTP and JSON, through one origin.

1. **Client.** The client folder is a single page app built with Vite, TypeScript, React, React Router, TanStack Query and Tailwind. It has seven screens: login, dashboard, the ticket queue, my tickets, alerts, new ticket and the ticket page. It holds no business rules. Every ticket the API sends carries its own permissions and the list of statuses it may move to next, and that is what decides which buttons appear. Every queue filter, sort and page number goes to the server as is. One mutation hook sends all ten kinds of ticket command (edit, status, assign, claim, collaborators, reply, archive, restore, acknowledge) and then refreshes the cached ticket, its timeline and replies, the ticket queue, the alerts and the dashboard. The nav badge and the dashboard poll every 60 seconds, and a ticket page polls every 10 seconds while its response clock is running. The client keeps its own small types file that mirrors the API, which I come back to in the not built list.

2. **API.** The server folder is an Express and TypeScript app with zod for validation and Drizzle for SQL. It has three layers, and the calls only go downward: routes call services and services call the domain.
   1. **Domain.** Plain functions with no database and no HTTP. They hold the status transition table with its refusal messages, the response clock maths and a single function that answers "can this user do this action on this ticket". The clock maths takes the current time as an argument instead of reading it, which is how the seed can replay nine weeks of history and how tests move time around.
   2. **Services.** The write side has one function per action, such as change status, assign or reply. Each one is a transaction that locks the ticket row, checks permission and the rule, updates the ticket and appends a timeline event. Bulk actions loop over those same functions, one transaction per ticket. The read side builds the ticket detail, the ticket queue (search, filters, sort and paging in SQL, shared with the CSV export), the alerts and the dashboard. A visibility module holds the "who sees which tickets" rule as SQL for lists, and a test checks that it agrees with the single ticket version in the domain layer. The breach email logic lives here too.
   3. **Routes.** HTTP and nothing else: validate the request with zod, build the context (database, acting user, current time), call a service and shape the JSON.

   Next to these, the queue folder starts the job queue and hands each job to a service function. The mailer (Resend over fetch, a console logger when no key is set, and a demo wrapper that redirects every email to one inbox) sits in the lib folder.

3. **Postgres.** It stores everything, and it enforces the rules that must hold no matter what code runs. Foreign keys restrict deletes on anything with history, so tickets are archived and never deleted. Check constraints cover things like a closed ticket always having a closed time, a ticket's response clock having a running since time exactly when it has a due time, and a reply never being both from the customer and internal. Triggers refuse any update, delete or truncate on the timeline and on replies, so history is append only even if I later add a careless endpoint. Composite primary keys allow one alert acknowledgement and one breach email per ticket per SLA cycle. The job queue lives here too: pg boss keeps its jobs in its own schema in this same database, so there is nothing extra to host. The schema doc has every table and the line between database rules and application rules. Which transitions are legal and who may do what stays in the application, because those need readable refusal messages.

4. **Job queue worker.** It runs inside the API process, not as a separate service, using pg boss with two queues. The sweep queue gets a job every 15 minutes from a schedule and one more at startup, because a sleeping free host can miss the schedule. The breach email queue gets one job per ticket and SLA cycle, with a policy that allows only one waiting or running job for each, and it retries up to five times with a growing delay starting at 60 seconds. The workers poll every 30 seconds, and the pool is capped at 3 connections because Neon's free tier has a small connection limit. The sweep and email logic are plain service functions that take their database, mailer and clock as arguments, so the tests run them on PGlite with a fake mailer. The job queue is optional and fails soft. If it cannot start, tickets still work and only emails stop, and on SIGTERM it finishes running jobs for up to 10 seconds first. In production it refuses to start without an email key, so a breach can never be recorded as emailed when no email could go out (decision 2 in decisions.md says why).

5. **Cross cutting concerns.**
   1. **Auth.** Passwords are hashed with bcryptjs. Login creates a random 32 byte token and stores only its sha256 hash in the sessions table, so a leaked table cannot be replayed as cookies. The token goes to the browser in an httpOnly cookie that is SameSite Lax, Secure in production and valid for 7 days. Auth middleware hashes the cookie, joins the session to its user and answers 401 if there is no live session.
   2. **Account lockout.** Five wrong passwords lock an account for 10 minutes, counted in one atomic update so parallel guesses cannot slip under the limit. A locked account answers 429 with a retry time. An unknown email gets exactly the same answer as a wrong password, and the password is always checked so timing does not give the email away. There is no per IP limit, only per account. Requests pass through Vercel and then Render, and I could not establish which client address the API really sees, so I did not build a limit I could not trust. That means password spraying across several accounts is not slowed down.
   3. **Security headers.** The API uses the helmet package on every response. The client gets its own set from the Vercel config: a strict content security policy that only allows its own origin, no sniffing, no framing, a referrer policy and a permissions policy that turns off camera, microphone and location.
   4. **Validation and errors.** Zod checks every request body, query string and the environment variables at startup, and a failure becomes a 422 with the first problem as a sentence. Writes must send a JSON body or get a 415, a second line of defence against cross site requests behind the SameSite cookie. Every error leaves the API in one shape with a code and a message.

6. **How they talk.** The browser and the API talk over HTTP and JSON, and the browser only ever calls its own origin. Anything under the api path is forwarded to Express, by Vite's proxy in development and by a Vercel rewrite in production, so the httpOnly session cookie is first party and I never had to set up CORS at all. The cost is two proxy hops in production, which is exactly why the per IP limit above is missing. The API talks to Postgres through the pg driver. The worker talks to the same database through pg boss's own connections, and sends email over HTTPS to Resend.

## Where does each piece run?

Three hosted services, all on free tiers, plus GitHub for automation.

1. **Client: Vercel.** A static build. The Vercel config forwards api paths to the Render service, sends every other path to the single HTML page, and sets the security headers. SUBMISSION.md has the live link.
2. **API and worker: Render.** One free web service, defined in render.yaml at the repo root. It builds the TypeScript and runs the migrations on every start, which is safe because they are idempotent, and the free plan has no separate pre deploy step. There are 6 migrations. It has a health check endpoint that runs a trivial query, so it touches the database too. The free plan sleeps after about 15 minutes idle, so the first request after a sleep is slow. The worker is part of this process, so it sleeps when the service sleeps. Pg boss needs Node 22.12 or newer, so the blueprint pins Node 22.
3. **Database: Neon.** Free tier Postgres. The connection string lives only in Render's environment variables.
4. **GitHub Actions.** A CI workflow runs on every push to main and every pull request: typecheck and run the 147 server tests, then typecheck and build the client. A second workflow calls the health check once an hour to wake the sleeping server, and on waking the server runs a sweep straight away. That is what lets breach emails go out overnight, though one can still be up to about an hour late.
5. **Locally.** Docker compose runs Postgres 16 and I run the API and client dev servers separately. The tests need nothing installed, because they use PGlite, which is Postgres compiled to WebAssembly running inside the test process.

One gap to be straight about: the tests run on a single connection, so they cannot make two people act at once. I checked the row lock once by hand on a real Postgres with multiple connections, and exactly one request won in 20 of 20 races. That check is not in the test suite, so nothing guards it against regression.

## What is the request path for one representative user action, end to end?

An agent is on ticket 42, which is Open, and clicks "Wait on customer (Pending)".

1. The ticket page's command hook sends a POST to the ticket's status endpoint with the target status in a JSON body. The session cookie goes along on its own.
2. In production, Vercel's rewrite forwards the request to the API on Render.
3. Express parses the JSON, and a middleware refuses any write that is not JSON. The auth middleware then hashes the cookie token, looks up the session row joined to its user and attaches the user to the request. No session, or an expired one, means 401.
4. The route validates the id and the body with zod (422 if bad) and calls the change status service with the database, the acting user and the current time.
5. The service opens a transaction and locks the ticket 42 row with SELECT FOR UPDATE, then reads its collaborators. Two people acting on the same ticket at once are serialised, and the second sees the first one's result.
6. It checks permissions. If the agent cannot see the ticket at all, it is a 404, so a hidden ticket looks the same as a missing one. If they can see it but cannot change its status, it is a 403 with the reason. Then the transition table checks that Open to Pending is legal, and an illegal move is a 409 with a sentence explaining why.
7. Moving to Pending pauses the response clock. The time run so far is added to the elapsed counter, and the running since and due time columns are cleared. With no due time, the ticket drops out of alerts and the breach sweep.
8. The service updates the ticket row and inserts a status changed event (from open, to pending, by this agent), then commits. The database triggers and constraints are the backstop here, though nothing in this path should trip them.
9. The route answers with the ticket as it is now: fields, clock, permissions and allowed next statuses. The client puts that in its cache and invalidates the timeline, the replies, the ticket queue lists, the alert count and the dashboard, so the nav badge updates too.

## A second path: the breach email, with nobody looking

This one is not started by a click. It is the job queue at work (decision 2 in decisions.md).

1. When the API starts, or every 15 minutes while it is awake, pg boss hands a sweep job to the worker.
2. The sweep runs one query. It looks for tickets that are not archived, have a due time that passed more than an hour ago, and have no row yet in the SLA notifications table for their current SLA cycle. A Pending or Resolved ticket has no due time, so it never matches. It queues at most 100 tickets per sweep, and the next sweep picks up the rest.
3. For each ticket it puts a breach email job on the second queue. That queue allows only one waiting or running job per ticket and cycle, so a sweep that overlaps the last one adds nothing.
4. The email worker takes a job and looks at the ticket again, since it may have been resolved, paused or archived in the meantime. If it is still breaching, the worker works out who to email, which is the assignee, or the supervisors if nobody is assigned.
5. It writes a row to the SLA notifications table first, as a claim. If that row already exists, another run got there first and the worker stops. Then it sends the email through Resend with a link to the ticket.
6. If sending fails, the claim is deleted and the job throws. Pg boss retries it later with a longer wait each time, up to five times.
7. Once the claim row exists, the ticket page shows a line in the response clock card saying who was emailed and when. A reopen starts a new SLA cycle, so a ticket that breaches again gets a new email.

## What did you decide not to build, and why?

Ordered by how much it matters, most first.

1. **A customer portal or inbound email.** Customers are not users here. An agent logs the customer's reply on their behalf ("Log customer's reply"), and that is what moves a Pending ticket back to Open. It is the weakest part of the model, since it depends on the agent remembering to do it, and a real helpdesk would not ask that.
2. **Business hours SLAs.** The response clock runs on wall time, so an urgent ticket raised at midnight breaches at 1am. Business hours bring in timezones and holidays, which felt like a week of work on its own.
3. **An always on worker.** The worker lives inside the free Render service, which sleeps, so an hourly GitHub call wakes it and a breach email can be up to about an hour late overnight. A separate worker on a paid plan would fix that and cost money I did not want to spend on a take home.
4. **A per IP login limit.** Only the per account lockout exists, because of the two proxy hops described above, so password spraying across accounts is not slowed down. The demo logins are public, which makes this less bad than it would be on a real system, though not good.
5. **A permanent concurrency test, and tests for pg boss itself.** The one off check on a real multi connection Postgres is not in the suite, and I checked the job queue's behaviour by hand in a scratch schema. Neither has an automatic guard, so a regression in either would slip through quietly.
6. **Sign up, password reset and user management.** Users come from the seed. Because the demo logins are public, a password change feature would let a stranger lock reviewers out.
7. **A shared types package.** The client and API deploy separately, so the client has its own small types file mirroring the API. It can drift, and I am not thrilled about that. A test or a generated file would fix it.
8. **More kinds of email.** The job queue could also send assignment emails, replies to customers, an at risk warning before a breach or a daily summary for supervisors. I only built the breach email, since it is the one the brief's response time promise needs most. Alerts themselves need no background job, because they are a query over the stored due time.
9. **Real time updates over websockets.** The badge, alerts list and dashboard poll every 60 seconds. That is fine for a queue and means a ticket can look up to a minute out of date.
10. **Streaming CSV.** The export is built in memory and capped at 5,000 rows, with a response header that says when it was cut off. A supervisor with more tickets than that has to filter first.
11. **A chart library.** One chart of eight bars is plain HTML, so a library would be weight for nothing.
12. **Any of the stretch ideas.** All the time went into the ten required goals, the breach email and their tests.
