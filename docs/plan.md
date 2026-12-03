# Plan

I planned about 12 hours as six sessions of roughly two hours, each with one theme and a done check. The six sessions got built mostly in the planned order, but the deploy I wanted on day one slipped until the last evening, and three of the middle sessions ran together as one sitting. After the plan was finished I added a breach email on a job queue, account lockout, CI and some hosting hardening, and I describe that separately so the original plan and the extra work are not mixed up.

## How did you break the work into sessions?

Each session had one theme and a done check, so at the end of a sitting I could tell whether it was finished or only felt finished. The estimates add up to 12 hours.

1. **Session 1, foundation and deploy.** Scope: git repo, the Express server and the React client, users and sessions tables, login, logout and "who am I", a protected layout, seeded users, and the Neon, Render and Vercel setup. Done check: both roles can log in on the live URL. Estimate: 2.5 hours.
2. **Session 2, domain core.** Scope: the full schema with the append only triggers, the pure rule modules (status transitions, SLA clock, permissions) with table driven tests, and every ticket service. Done check: the tests pass and an UPDATE on the ticket events table fails in a SQL shell. Estimate: 2 hours.
3. **Session 3, ticket API and ticket page.** Scope: routes for create, edit, status, assign, collaborators, replies, timeline, archive and restore, plus the ticket page and the create and edit form. Done check: goals 2, 3, 4 and 9 work in the browser and an illegal move shows the server's reason. Estimate: 2 hours.
4. **Session 4, ticket queue, bulk and export.** Scope: the list endpoint with search, filters, sort and paging, My tickets, bulk reassign and bulk close with a result for every ticket, and the CSV export. Done check: goals 5, 6 and 7 work. Estimate: 2 hours.
5. **Session 5, alerts, dashboard and seed.** Scope: the alerts page, nav badge, acknowledge, dashboard numbers and the eight week chart, and a seed script that drives the real services. Done check: goals 8 and 10 work on realistic demo data. Estimate: 2 hours.
6. **Session 6, ship and document.** Scope: deploy, seed production, walk through the app as each role (including trying forbidden actions directly against the API), fix what breaks, and write the docs. Estimate: 1.5 hours.

Every session was meant to end the same way: the app still runs, the work is committed in small commits during the sitting, and about ten minutes go on notes about decisions and prompts.

The git history roughly matches this shape. The server scaffold is dated 30 November. The client scaffold and the schema, rules and services are dated 1 December. The ticket routes, ticket page, queue, alerts, dashboard, seed and Render blueprint are all dated 2 December. The restyle, the submission docs and the Vercel rewrite pointing at the Render API are dated 3 December.

### After the plan

None of this was in the six sessions. I added it once the ten goals and the docs were done, so none of it has an estimate.

1. **Breach email on a job queue.** I wanted an email to go out an hour after a ticket breaches, which needs something running when nobody has the page open. My first version was a free GitHub schedule calling a secret protected endpoint on the API. I then replaced it with pg boss, so that retries and duplicate protection came from a library and not from my own code. That version does not appear as its own commit, so I only know it existed from my notes and from decision 2 in decisions.md. The pg boss version is committed on 4 December, together with a migration for the notifications table.
2. **Account lockout and security headers.** Five wrong passwords lock an account for 10 minutes. This added a sixth migration, a client side header setup and a server side one.
3. **CI.** A GitHub Actions workflow typechecks and tests the server and typechecks and builds the client on every push.
4. **A one off concurrency check.** I ran a script against a temporary real Postgres with ten connections, because the test suite runs on single connection PGlite and cannot make two people act at once. It is not part of the suite.
5. **Free hosting hardening.** An hourly GitHub workflow wakes the sleeping Render server so the queue can run overnight, the server runs a sweep as soon as it wakes, and in production the job queue refuses to start without an email key.

## What order did you build in, and why that order?

1. **Foundation and a live deploy first.** Two hosts and a login cookie that has to survive a proxy was the biggest unknown. The cookie dependency forced this first: nothing else is worth building if login does not work in production, and finding that out on day one costs an hour while finding it out on the last night could sink the project.
2. **Domain rules before any UI.** The lifecycle, the SLA clock, permissions and the uneditable history are what the brief actually tests. They are plain functions with unit tests, so every route and screen could be a thin layer over them. The schema had to come with them, because the append only triggers and check constraints are part of the rules.
3. **Single ticket flows before the ticket queue.** Bulk actions reuse the single ticket services, and a queue is pointless until there are tickets you can open and act on.
4. **Ticket queue, bulk actions and CSV together.** They share one query builder and one visibility rule, so building them in one pass avoided writing that rule twice.
5. **Alerts, dashboard and seed last.** They are read only views over data that already exists, and the seed needs every service in place so the demo timelines and the SLA columns agree with each other.
6. **Ship and document.** The docs came last in the plan, though I kept notes as I went.

I did not follow step 1 as planned. I built the server and client scaffolds in session 1 but did not deploy, and the deploy kept being pushed back while features went in. Git shows the Render blueprint on 2 December and the Vercel rewrite pointed at Render on 3 December, three days after the first scaffold. So the risk I meant to retire first was the one still open at the end. It turned out fine, but that was luck and not a plan.

## What did you estimate versus what it actually took?

I did not track hours per session, and I would rather say that than invent numbers. The real hours are for me to fill in SUBMISSION.md. What I can give here is what git and my notes show.

1. **Session 1** never met its done check in its own sitting. The scaffolding went fine, but the live login only worked on 3 December. The client scaffold also landed on 1 December, the same day as the session 2 work, so session 1 spilled into the next day.
2. **Session 2** came closest to its estimate. The one surprise was that Drizzle wraps Postgres errors, so my first database tests looked for the wrong message and six of them failed until I checked the wrapped cause. The suite stood at 80 tests after this session. It is 147 now, with 6 migrations.
3. **Sessions 3, 4 and 5** ran as one long sitting on 2 December instead of three. All three done checks passed. The parts that took longest were the seed, where getting realistic data out of the real services with a simulated clock took far more than I budgeted, and a few bugs I describe in the AI prompts doc.
4. **Session 6** was the deploy, the restyle and these docs, on 3 December. I checked the goals against the live API as both roles, including actions that should be refused. I have not yet clicked through every screen on the live site as each role.

I should be careful about what the timestamps prove. Several commits share the same second or sit seconds apart, for example the three session 2 commits on 1 December and three more on 4 December. That tells me I wrote the work and then committed it in layers at the end of a stretch, which is weaker than the small commits during the sitting that I planned. The commit times show the order I built in, but they cannot be read as a stopwatch.

The sessions did not keep the shape I drew, and I cannot say from git whether the total stayed near 12 hours. The extra work after the plan came on top of that, and I did not estimate any of it.

## What did you cut when you ran short?

**Planned to cut first.** Visual polish, a user management screen, "edited" timeline entries, removing collaborators, and badge polling. In practice most of these survived. Edits are logged in the timeline, collaborators can be removed, the badge polls every 60 seconds, and a restyle commit on 3 December went in after all.

**Actually cut or left out.**

1. Most stretch goals. The time went into the ten required goals and their tests. The breach email is the one stretch item I built, and I built it after the plan was finished.
2. User management, sign up, password reset and password change. These were deliberate skips and not a casualty of time. The demo logins are shared and public, so those flows would add surface and protect nothing. Users come from the seed.
3. A responsive layout. It is usable on a laptop and I have not tried hard on a phone.
4. A permanent test for two people acting on the same ticket at once. The row lock is there, and the one off script checked it, but the suite is single connection so it cannot cover it.
5. Streaming CSV. The export is built in memory and capped at 5,000 rows.

**Deliberately never cut.** Server side permission checks, rejected status moves with a reason, the append only timeline, a result for every ticket in a bulk action, and an acknowledged alert coming back after a reopen. These are what the brief is really testing, so I protected them even when other things slipped.

## What I would do differently

1. Make the deploy in session 1 non negotiable. Moving it to the end left my biggest early risk open for three days.
2. Budget an extra hour for the seed data. I underestimated it badly.
3. Write down start and stop times per session. Without them I cannot answer the estimate versus actual question with numbers.
4. Commit after each step, not in layers at the end of a stretch, so the history shows the real order and pace.
5. Decide earlier whether I want anything that runs without a user request. I said no queue first, then added one, and the free hosting hardening it needed was work I could have planned.
6. Turn the concurrency check into a permanent test on a real Postgres, so it keeps protecting the row lock after I stop looking at it.
