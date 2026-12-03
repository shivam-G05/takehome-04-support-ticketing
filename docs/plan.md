# Plan

## How did you break the work into sessions?

I planned for about 12 hours split into six sessions of roughly two hours. Each session got one theme and a "done when" check, so at the end of a sitting I could tell whether it was actually finished or just felt finished.

1. Foundation and deploy. Git repo, the Express server and the React client, users and sessions tables, login, logout and "who am I", a protected layout, seeded users. Done when both roles can log in on the live URL. Estimate 2.5h.
2. Domain core. The full schema with the append only triggers, the pure rule modules (status transitions, SLA clock, permissions) with table driven tests, and every ticket service. Done when the tests pass and an UPDATE on the ticket events table fails in a SQL shell. Estimate 2h.
3. Ticket API and ticket page. Routes for create, edit, status, assign, collaborators, replies, timeline, archive and restore, plus the ticket page and the create/edit form. Done when goals 2, 3, 4 and 9 work in the browser and an illegal move shows the server's reason. Estimate 2h.
4. Queue, bulk and export. The list endpoint with search, filters, sort and paging, My tickets, bulk reassign and bulk close with per ticket results, CSV export. Done when goals 5, 6 and 7 work. Estimate 2h.
5. Alerts, dashboard and seed. Alerts page, nav badge, acknowledge, dashboard numbers and the eight week chart, and a seed script that drives the real services. Done when goals 8 and 10 work on realistic demo data. Estimate 2h.
6. Ship and document. Deploy, seed production, walk through as each role (including trying forbidden actions directly against the API), fix what breaks, write up the docs. Estimate 1.5h.

Every session was supposed to end the same way: app still runs, work committed in small commits during the session rather than one lump at the end, and ten minutes on notes about decisions and prompts.

## What order did you build in, and why that order?

1. Foundation first, because the riskiest unknown was the login cookie working through two hosts and a proxy. I wanted to find that out on day one, not on the last evening.
2. Domain rules before any UI. The lifecycle, the SLA clock, permissions and the uneditable history are what the brief actually tests. I wrote them as plain functions with unit tests so every route and screen could be a thin layer on top.
3. Single ticket flows before the queue. Bulk actions reuse the single ticket services, and a queue is pointless without tickets you can open and act on.
4. Queue, bulk and CSV together, because they share one query builder and one visibility rule.
5. Alerts, dashboard and seed last. They are read only views over data that already exists, and the seed needs every service in place so the demo timelines and SLA columns agree with each other.
6. Ship and document.

I didn't stick to step 1 as planned. I built the server and client scaffolds in session 1 but didn't deploy, and the deploy kept getting pushed back while the features went in. That's the biggest gap between the plan and what happened, and it means the risk I meant to retire first is the one still open at the end.

## What did you estimate versus what it actually took?

Session 1 never hit its done check, because the deploy never happened in it. The scaffolding itself went fine.

Session 2 roughly matched the estimate. The one surprise was that Drizzle wraps Postgres errors, so my first database tests looked for the wrong error message and six of them failed until I checked the wrapped cause instead.

Sessions 3, 4 and 5 ended up as one long sitting rather than three separate ones. I still committed after each step, so the history shows the order (ticket routes, ticket page, queue server side, queue page, alerts and dashboard endpoints, seed, dashboard and alerts pages, Render blueprint). All three done checks passed. The parts that ate the most time were the seed (getting realistic data out of the real services with a simulated clock) and a few bugs I describe in the AI prompts doc.

Session 6 was the deploy plus these docs. The app is live now, and I checked each goal against the live API as both roles. Exact hours per session are recorded in SUBMISSION.md once I've added them up.

After the deploy I added one more piece: emailing a ticket an hour after it breaches, with a job queue. I first built it as a free scheduler calling a secret protected endpoint, then moved it onto pg boss when I decided to use a queue, so that retries and duplicate protection would come from a library instead of my own code. Decision 2 has the details. It is not one of the ten goals.

Lesson for next time: I'd treat "deploy in session 1" as non negotiable instead of letting it slide, and I'd budget an extra hour for seed data, which I badly underestimated.

## What did you cut when you ran short?

What I planned to cut first if time ran short was visual polish, a user management screen, "edited" timeline entries, removing collaborators, and badge polling. In practice most of those survived: edits are logged in the timeline, collaborators can be removed, and the badge polls every 60 seconds.

What actually got cut or left out:

1. Most stretch goals. All the time went into the ten required goals and their tests, apart from the breach email described above.
2. User management, sign up and password reset. Users come from the seed.
3. A responsive layout. It's usable on a laptop, I haven't tried hard on a phone.
4. A test for two people acting on the same ticket at the same time. The row lock is there, but the test database is single connection so I couldn't cover it.
5. Streaming CSV. The export is built in memory and capped at 5,000 rows.

Things I said up front I would never cut, and didn't: server side permission checks, rejected status moves with a reason, the append only timeline, per ticket bulk results, and an acknowledged alert coming back after a reopen.
