# Submission

A shared support ticket queue that replaces a group inbox. Agents pick up tickets, reply and move them through a lifecycle with a response clock. A supervisor sees the whole queue and can reassign and close. All ten goals in the brief are built. This file is the map: where to look, how to log in, what I checked, and where I fell short.

## Links

**GitHub repository:** `https://github.com/shivam-G05/takehome-04-support-ticketing`

**Live application:** https://takehome-04-support-ticketing-three.vercel.app

## Notes for the reviewer

**Before you open the link**

1. The API runs on Render's free plan, which sleeps when idle. The first load after a quiet spell can take about a minute while it wakes up, and the login page shows a note while it waits. That is the free tier, not a broken deployment. If it looks stuck, give it a minute and try again.
2. Please do not type wrong passwords repeatedly on the demo accounts. Five wrong passwords in a row lock that account for 10 minutes, and it unlocks by itself.
3. The response clocks run on real time. Tickets that were open when the demo data was seeded keep ageing, so the longer after seeding you look, the more of them show as breaching. That is the clock working as designed.

**Where to start reading**

1. The architecture doc first, for the pieces and one request followed end to end.
2. The schema doc for the data model and the rules the database enforces itself.
3. The decisions doc, which has six real decisions and two I reversed.
4. The plan doc for the order I built in, and the AI prompts doc for how I used Claude Code, including what it got wrong.
5. The git history, which follows the order the work happened in.

**Things worth trying**

1. Log in as Jordan, open a ticket and pick an illegal move from the Other move dropdown. The server refuses it and says why.
2. Log in as the supervisor, select several tickets in the ticket queue and bulk close them. Some go through and some are refused, each with its own reason.
3. Open the ticket called Password reset emails arrive hours late. Its alert was acknowledged and then came back after the ticket was reopened and breached again.

**Running it locally**

Start Postgres with Docker Compose. In the server folder run the migrations, the seed and the dev server, then start the dev server in the client folder. The server tests need no database at all.

## Demo credentials

All five demo accounts share one password: `demo-password-2026`

1. **Supervisor:** `supervisor@helpdesk.test`. Sees every ticket, can reassign and close.
2. **Agent:** `jordan@helpdesk.test`
3. **Agent:** `riley@helpdesk.test`
4. **Agent:** `sam@helpdesk.test`
5. **Agent:** `taylor@helpdesk.test`

These are public demo logins and nothing else uses them. Agents only see tickets they are assigned to, collaborate on, or that are unassigned.

## Stack

1. **Frontend:** React with TypeScript on Vite, with React Router, TanStack Query and Tailwind. It is what I am quickest with, and it keeps no business rules of its own. The one chart is plain HTML, because adding a chart library for eight bars was not worth it.
2. **Backend:** Express 5 with TypeScript, with zod for validation and Drizzle for SQL. It is what I know best, and putting every rule behind one HTTP API makes it easy to show that permissions are enforced on the server. One job has to run while nobody is looking, which is emailing a ticket an hour after it breaches. For that I added pg boss, a job queue that keeps its jobs in the same database, and Resend to send the email. Decision 2 in the decisions doc explains why.
3. **Database:** Postgres. I wanted triggers for history nobody can edit, enums, and trigram search, and Postgres has all three. It runs on Neon in production, in Docker locally, and as PGlite in the tests.
4. **Hosting:** Vercel for the client, Render for the API and Neon for the database, all on free tiers. Vercel forwards the API path to Render, so the login cookie stays a first party cookie. A small GitHub workflow calls the API's health check once an hour, because the job queue only runs while the free server is awake.

## Goal checklist

1. **Accounts and roles.** Done. Email and password sign in with a session cookie, and supervisor and agent roles. Every permission is checked by the API, and HTTP tests cover agents trying to reassign, close, or touch tickets that are not theirs.
2. **Tickets.** Done. Create and edit with subject, description, requester, priority and category. Archived tickets drop out of the default ticket queue, alerts and dashboard, cannot be changed until restored, and keep their history. A show archived only filter finds them.
3. **Replies inside tickets.** Done. A customer visible reply, an internal note, or a customer's reply logged by an agent, all shown in order.
4. **Ticket lifecycle.** Done. The server refuses illegal moves with a reason. The clock pauses in Pending and a customer reply resumes it. A closed ticket can be reopened for 7 days. Response targets are 1h, 4h, 24h and 72h by priority.
5. **Collaborators.** Done. Any number per ticket, and the My tickets list shows everything an agent is assigned to or collaborating on.
6. **Finding tickets.** Done. Search, filters, sorting, pagination and the total all happen in SQL, and the filters live in the URL.
7. **Bulk actions and CSV.** Done. Bulk reassign and bulk close return a result for every ticket, including each refusal and its reason. The CSV is exactly the filtered ticket queue, capped at 5,000 rows.
8. **Dashboard.** Done. Open, pending, resolved this week and breaching counts, plus breakdowns by status and by agent, and resolved per week for eight weeks. Agents see their own slice.
9. **History you cannot rewrite.** Done. Every change writes a timeline event, and Postgres triggers refuse updates, deletes and truncates on events and replies. I tested that with raw SQL.
10. **SLA alerts.** Done. A ticket shows as at risk in the last quarter of its target and as breached after it, with a badge in the nav. Acknowledgements are kept per SLA cycle, so an alert comes back after a reopen that breaches again, and there is a test for exactly that.

**What I checked, and how**

1. 147 server tests pass. They run on PGlite, a real Postgres in memory, so the triggers and constraints are exercised for real. A GitHub Actions workflow runs the typecheck, the tests and the client build on every push, and the last two runs were green.
2. On the live URL I ran a script against the API as both roles. It covered all five logins, the ticket queue with search, filters, sorting, paging and a total, the CSV export, the alert list and badge, the dashboard, ticket detail and replies, an illegal move refused with a reason, an agent refused when reassigning, and bulk close and bulk reassign returning a result per ticket. Those checks only read data or tried actions that should be refused, so the demo data was left alone.
3. I ran a concurrency check once, on a temporary real Postgres with ten connections. In 20 races of two people resolving the same ticket at the same instant, exactly one won every time and the other was refused, with no duplicate timeline events. In 20 races of a reassign against a status change, every result was consistent.

**What I have not checked.** I have not clicked through every screen on the live site as each role, and the actions the live script left alone (creating, editing, archiving, replying and adding collaborators) are only covered by the tests, not by hand on the live site.

**Beyond the ten goals**

1. **Breach emails.** When a ticket has been past its response target for an hour, the assignee gets an email, or the supervisors do if nobody is assigned. It is sent once per ticket per SLA cycle, and the ticket page shows who was emailed and when. The job queue has run on the live server and recorded its first six emails as sent. Every email goes to one inbox of mine, because the seeded users have made up addresses.
2. **Security.** An account locks for 10 minutes after 5 wrong passwords in a row, and both the API and the client send security headers.

## How much time did you actually spend?

I did not keep a timesheet, so I will not give a number I cannot back up. The work ran from 30 November to 4 December. Sessions 1 and 2 were separate sittings, sessions 3 to 5 became one long sitting, and the deploy, the breach emails, the security work and the docs came last. The plan doc compares what I estimated with what happened, and the git history shows the order, though not the durations.

## What would you do next, with another 12 hours?

1. Click through every screen on the live site as each role, and try the actions the live script left alone.
2. Make the concurrency check a permanent test. It needs a multi connection Postgres, and the suite runs on single connection PGlite, so for now it exists only as the one off run described above.
3. Cursor pagination and a cached alert count, which are the first things I expect to strain at 100x. The schema doc has the reasoning.
4. A stretch goal. Probably automatic routing by category, since it fits the existing services cleanly.
5. A per user timezone, so this week on the dashboard is the reader's week and not UTC's.
6. Upgrade zod and drizzle, which the dependency audit flags, and add a login limit per IP address.

## What are you least happy with in this codebase, and why?

1. **The visibility rule exists twice.** It is written once in TypeScript for a single ticket and once in SQL for lists. A test checks they agree ticket by ticket, but someone changing one could still forget the other.
2. **The client mirrors the API's types by hand.** A renamed field only shows up at runtime. Shared or generated types would fix it.
3. **Customer replies are logged by agents.** With no inbound email, the customer replied is only as reliable as the agent who logs it, and that event restarts the clock.
4. **The job queue only runs while the free server is awake.** An overnight breach email can be about an hour late. A server that never sleeps, or a hosted scheduler that wakes the API at the right moment, would fix it.
5. **No sign up, password reset or password change, on purpose.** The demo logins are public, so anyone could change the supervisor's password and lock reviewers out. Login is throttled per account but not per IP address, because requests pass through Vercel and then Render and I could not confirm which address the app really sees. Password spraying across many accounts is not slowed down.
6. **The deploy slid to the end.** I planned it first for good reasons and then did not follow my own plan, which left less time to test the deployed app.
