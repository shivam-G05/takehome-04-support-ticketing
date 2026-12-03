# AI prompts

I used Claude Code (the desktop app) for most of this project: planning, scaffolding, writing the rules and services, tests, and first drafts of these docs. The prompts below are the ones I actually sent, in order, grouped by what I was trying to do. My prompts were short and typed quickly, so they're quoted as I wrote them, typos included. For each one I've written what came back and what I changed or pushed back on.

## Understanding the brief

### Prompt

"Read and understand all the md files"

### What you got

A summary of the brief: the ten goals with their exact rules, how it's assessed (judgement, git history, the AI prompts file), and that the six other markdown files were empty templates. It called out the parts that were easy to get wrong: the clock pausing in Pending, the reopen window, history that can't be edited, per ticket bulk results, and alerts coming back after a reopen.

### What you corrected

Nothing. I used it as my checklist for the rest of the week.

## Planning the build

### Prompt

"Plan the build"

### What you got

A plan built on Next.js on Vercel with Neon Postgres, a data model, a lifecycle table, the SLA clock idea (store a due time, key acks by cycle), its reading of the vague parts of the brief, a six session plan and a cut list.

### What you corrected

The stack. I'm faster in plain Express and React than in Next, so I asked for that instead (next prompt). This is decision 1, the one I reversed.

### Prompt

"use the typescript express and react and now tell em the exact plan that we will follow and i can write in .md files"

### What you got

A detailed plan for Express and React: repo layout, the full schema, the rules, a permissions table, the API routes, the deploy (including having Vercel forward the API path to Render so the cookie stays same site), seed data, sessions, and a list of decisions to log. But it also wrote the plan straight into docs/plan.md, which is one of the files that gets submitted.

### What you corrected

I didn't want AI text landing in submitted files without me going through it first, so I told it:

"dont make any change in .md that will be submitted"

It put docs/plan.md back to the original template and gave me the plan in chat.

## Setting up a drafts workflow

### Prompt

"create a dummy folder and add it in .gitignore and then add every change there according to that .md file template i will verify then write that data in original.md"

### What you got

A git ignored dummy folder with drafts of SUBMISSION.md and the five docs, each following its template, with placeholders wherever only I could answer (my reasons, my time). The real files stayed as templates.

### What you corrected

This is how I worked for the rest of the project: drafts piled up in the ignored folder as I went, and the real files only got written at the end, from drafts I'd checked against the code.

## Git housekeeping

### Prompt

"commit them dont push yourself as co author"

### What you got

A commit of the React client scaffold under my name with no co author line. It also pointed out that the earlier server commit still had one.

### Prompt

"remove co author from the earlier commit too"

### What you got

It found the line on two commits, not one, and rewrote the messages to drop it, keeping the code and dates the same, with a backup branch until I confirmed. Then I had it delete the backup.

### What you corrected

Nothing in the output. I wanted the history under my own name because I'm the one answering for every commit in it, and there was no remote yet so rewriting affected nobody.

## Session 2: schema, rules and services

### Prompt

"start session 2"

### What you got

The schema and migrations including the append only triggers, the three pure rule modules (transitions, SLA clock, permissions), the ticket services, and 80 tests. Docker wasn't running on my machine, so it went with PGlite for the database tests, which I ended up keeping on purpose (decision 12).

### What was wrong, and what was done about it

The first database tests checked that Postgres's own message ("append only", "foreign key") appeared in the thrown error. Six of them failed, because Drizzle wraps driver errors as "Failed query" and puts the real error in a cause property. The fix was a small test helper that looks at the cause. The whole suite (134 tests now) passes.

### What you corrected

I read the rule modules closely, since that's what I'd be asked about. The targets (1h, 4h, 24h, 72h), the 7 day reopen window and "only supervisors close, and only from Resolved" are choices I kept after going through them, and they're written up in decisions.md.

## Sessions 3 to 5: ticket API and page, queue, bulk, CSV, alerts, dashboard, seed

### Prompt

"Understand the complete project read all the md files now start building"

### What you got

It reread the brief, the drafts and my notes, ran the existing tests, then built the rest of the plan in one sitting, committing after each step (nine commits from the ticket routes through to the Render blueprint). It started Docker, ran the migrations against a real Postgres 16 for the first time, and checked each page in a headless browser as both roles. The suite ended at 134 tests.

### What was wrong, and what was done about it

This session had the most mistakes, which is why it's the longest entry.

1. **Bulk results vanished.** The first queue page kept the per ticket bulk results inside the bulk action bar, which only renders while tickets are selected, and a successful bulk action clears the selection. So the results, the whole point of goal 7, unmounted the moment they arrived. The state was moved up to the page.
2. **The edit form would have sent the whole ticket.** It was initialised with the full ticket object, so the PATCH would have included id, status and so on, and the server's strict body validation would answer 422. Fixed by passing only the editable fields.
3. **A test helper name clash.** The HTTP test helper spread the database helper, which has an "as" function that builds a service context, and then defined its own "as" for HTTP clients, silently replacing it. The queue tests crashed in setup with "Cannot read properties of undefined (reading 'role')". The HTTP one was renamed to clientFor.
4. **An unrealistic seed.** The first seed left 30% of unassigned tickets unclaimed forever, so the alerts page showed unassigned tickets that were 55 days old. I spotted it on the dashboard screenshot. Now every unassigned ticket gets claimed within hours, and only brand new ones stay unassigned.
5. **A garbled first draft of the alert query builder.** It was nonsense and got rewritten before anything ran. Because I didn't trust it after that, there's now a test that checks the SQL "at risk" window agrees with the TypeScript clock function at the boundaries for every priority.

### What you corrected

The dashboard definitions (what counts as "open", what "resolved this week" means, whether agents see team wide numbers) and the alert visibility rule came out of this session. I went through them and kept them, and wrote down why in decisions.md, because they're interpretations of the brief that a reviewer could reasonably disagree with.

## Adding the job queue

### Prompt

Three prompts, in order. First: "i want to implement this feature that if breach is there of 1 hour it will send an email how can i do that". Then: "i want to use an queue tell me what we can use and will we deploy and what services we can add". Then: "lets use pg boss implement it tell me what you need then tell me what has changed on ui after that update the architectre and replace the 2 nd decision use humanized language update the md files accordingly".

### What you got

For the first prompt, a plan that used a free GitHub schedule to call a protected endpoint on the API every 10 minutes, a table remembering which breaches were already emailed, and Resend for sending. It was built and tested. For the second, a comparison of pg boss, BullMQ with Redis and hosted queues like QStash, with pg boss recommended because it needs no new service. For the third, pg boss with two queues (a sweep and a per ticket email job), the endpoint removed, an hourly health check ping in its place, a new line on the ticket page showing who was emailed, and the architecture, schema, plan, submission and decision 2 updated.

### What went wrong

One thing. The code assumed that giving each email job a singleton key was enough to stop duplicates. I checked pg boss against Neon in a scratch schema, and a second job with the same key was accepted. Only the exclusive queue policy refused it. The notifications table was already a second guard, which is why a duplicate could never have sent two emails, but the code comment would have been wrong.

### What you corrected

The queue policy, as above. I also left the automated tests on the plain functions rather than on pg boss itself, and said so in decision 2.

## Writing these docs

### Prompt

Roughly: write the final versions of the five docs and SUBMISSION.md from the drafts, check every claim against the actual code, keep the template headings, and write them plainly in my voice without marketing language.

### What you got

The files you're reading, built from my drafts and notes and checked against the code, the migrations, render.yaml and vercel.json.

### What you corrected

The drafts had placeholders for things only I could answer, like why I picked the stack. I asked for the deploy to be described as not done yet rather than written up as if it were live, and I went through the result before committing it.
