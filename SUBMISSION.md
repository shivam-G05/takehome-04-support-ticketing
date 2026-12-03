# Submission

## Links

**GitHub repository:** `https://github.com/shivam-G05/takehome-04-support-ticketing`

**Live application:** https://takehome-04-support-ticketing-three.vercel.app

## Notes for the reviewer

1. The API runs on Render's free plan, which sleeps when it's idle. The first load after a quiet spell can take about a minute while it wakes up. If the login page seems stuck, give it a minute and try once more. It isn't broken.
2. SLA clocks run on real time. Tickets that were open when the demo data was seeded keep ageing, so the longer after seeding you look, the more of them show as breaching. That's the clock working, not a bug.
3. Things worth trying. As Jordan, open a ticket and pick an illegal move from the "Other move" dropdown, and the server says why it's refused. As the supervisor, select several tickets in the Queue and bulk close them: some go through and some are refused, each with its own reason. The ticket "Password reset emails arrive hours late" has an alert that was acknowledged and then came back after the ticket was reopened.
4. To run it locally: start Postgres with docker compose, then in the server folder run the migrations, the seed and the dev server, and in the client folder run the dev server. The tests in the server folder need no database at all.

## Demo credentials

All demo accounts share the same password: `demo-password-2026`

1. Supervisor: `supervisor@helpdesk.test`
2. Agent: `jordan@helpdesk.test`
3. Agent: `riley@helpdesk.test`

Also seeded as agents with the same password: `sam@helpdesk.test` and `taylor@helpdesk.test`. These are public demo logins and nothing else uses them.

## Stack

**Frontend:** React with TypeScript on Vite, React Router, TanStack Query and Tailwind. It's what I'm quickest with. The one chart is plain HTML, no chart library.

**Backend:** Express 5 with TypeScript, zod and Drizzle. Again, what I know best, and having every rule behind one HTTP API makes "enforced on the server" easy to show and to test. For the one job that has to run while nobody is looking, emailing a ticket an hour after it breaches, I added pg boss, a job queue that keeps its jobs in the same Postgres database, and Resend to send the mail. Decision 2 in docs/decisions.md explains why.

**Database:** Postgres. I wanted triggers for the uneditable history, enums, and trigram search, and Postgres has all three. Neon in production, Docker locally, PGlite in tests.

**Hosting:** Vercel for the client, Render for the API, Neon for the database, all free tiers. Vercel forwards the API path to Render so the login cookie stays first party. A small GitHub workflow calls the API's health check once an hour, because the queue only runs while the free Render server is awake.

## Goal checklist

1. **Accounts and roles.** Done. Email and password, session cookie, supervisor and agent roles. Every rule is checked by the API, and there are HTTP tests for agents trying to reassign, close, or touch tickets that aren't theirs.
2. **Tickets.** Done. Create and edit with subject, description, requester, priority and category. Archived tickets drop out of the queue, alerts and dashboard (a "show archived only" filter finds them to restore), can't be changed until restored, and keep their history.
3. **Replies inside tickets.** Done. Public reply, internal note, or a customer's reply logged by an agent, shown in order.
4. **Ticket lifecycle.** Done. Illegal moves are refused with a reason. The clock pauses in Pending and a customer reply resumes it. Closed tickets can be reopened for 7 days. Targets are 1h, 4h, 24h and 72h by priority.
5. **Collaborators.** Done. Any number per ticket. "My tickets" lists everything I'm assigned to or collaborating on.
6. **Finding tickets.** Done. Search, filters, sort, pagination and the total all happen in SQL. Filters live in the URL.
7. **Bulk actions and CSV.** Done. Bulk reassign and bulk close return a result per ticket. The CSV is exactly the filtered queue, capped at 5,000 rows.
8. **Dashboard.** Done. Open, pending, resolved this week, breaching, by status, by agent, and resolved per week for eight weeks. Agents see their own slice.
9. **History you cannot rewrite.** Done. Every change writes a timeline event, and Postgres triggers refuse UPDATE, DELETE and TRUNCATE on events and replies (tested with raw SQL).
10. **SLA alerts.** Done. At risk (last quarter of the target) or breached, with a nav badge. Acks are per SLA cycle, so an alert comes back after a reopen that breaches again, and there's a test for exactly that.

All ten are built and tested (147 passing tests), and the app is deployed (Vercel for the client, Render for the API, Neon for Postgres). On the live URL I ran a script against the API as both roles. It covered all five demo logins, the queue with search, filters, sorting, paging and a total, the CSV export, the alert list and badge, the dashboard, ticket detail and replies, an illegal status move refused with a reason, an agent refused when reassigning, and bulk close and bulk reassign returning a result for every ticket. Those checks only read data or tried actions that should be refused, so the demo data was left alone. I have not yet clicked through the screens in a browser on the live site as each role.

On top of the ten, there is one extra: a breach email. When a ticket has been past its response target for an hour, the assignee gets an email, or the supervisors do if nobody is assigned. It is sent once per ticket per SLA cycle, the ticket page shows who was emailed and when, and the sending is done by the job queue. The queue has run on the live server and sent its first six breach emails. In this demo every email goes to one inbox of mine, because the seeded users have made up addresses.

A few things beyond the brief on the security side. An account is locked for 10 minutes after 5 wrong passwords in a row, the API and the client both send security headers, and a CI workflow on GitHub typechecks, tests and builds every push.

## How much time did you actually spend?

Total hours: roughly what the dates below suggest. The work ran from 30 November to early December. Sessions 1 and 2 were separate sittings, sessions 3 to 5 ended up as one long sitting, and the deploy plus these docs is the last session. docs/plan.md has more on estimate versus reality.

## What would you do next, with another 12 hours?

1. Click through every screen on the live URL as each role, and try the actions the live checks left alone: creating, editing, archiving, replying and adding collaborators.
2. Turn the concurrency check into a permanent test. I ran it once as a script on a temporary real Postgres with ten connections. In 20 races of two people resolving the same ticket at the same instant, exactly one won every time and the other was refused, with no duplicate timeline events. 20 races of a reassign against a status change also ended consistent. It isn't in the test suite, because the suite runs on single connection PGlite.
3. Cursor pagination and a cached alert count, the first things I expect to strain at 100x (see docs/schema.md).
4. A stretch goal. Probably automatic routing by category, since it fits the existing services cleanly.
5. A per user timezone, so "this week" on the dashboard is the reader's week and not UTC's.

## What are you least happy with in this codebase, and why?

1. The visibility rule exists twice: once in TypeScript for a single ticket, and once in SQL for lists. A test checks they agree ticket by ticket, but someone changing one could still forget the other.
2. The client mirrors the API's types by hand, so a renamed field only shows up at runtime.
3. Customer replies are logged by agents. With no inbound email, "the customer replied" is only as reliable as the agent who logs it, and that's the thing that restarts the clock.
4. The queue only works while the free server is awake, so an overnight breach email can be up to about an hour late. A paid server that never sleeps would fix it, and so would a hosted scheduler that wakes the API at the exact time.
5. No sign up, password reset or password change, on purpose. The demo logins are public, so anyone could change the supervisor's password and lock reviewers out. Login is throttled per account (the lockout) but not per IP address, because requests pass through Vercel and then Render and I couldn't check which address the app really sees. Password spraying across many accounts would not be slowed down.
6. The deploy slipping all the way to the end. I planned it first for good reasons and then didn't follow my own plan.
