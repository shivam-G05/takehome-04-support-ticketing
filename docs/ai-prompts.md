# AI prompts

I used Claude Code as a pair programmer for this whole project: it wrote first drafts of the code, tests and docs, and I directed it, ran what it produced and pushed back when something was wrong. The prompts below are the ones I actually sent, in order, grouped by what I was trying to do. My prompts were short and typed quickly, so they are quoted as I wrote them, typos included, with the punctuation marks I avoid in this doc taken out. Every group has the same five parts: the goal, the prompt, what came back, what was wrong and what I did about it. The ticket queue means the list of tickets, and the job queue means pg boss.

## 1. Understanding the brief

**Goal:** Get a checklist of what the brief actually requires before building anything.

**Prompt:** "Read and understand all the md files"

**What came back:** A summary of the brief: the ten goals with their exact rules, how it is assessed (judgement, git history, the AI prompts file), and that the six other markdown files were empty templates. It called out the parts that were easy to get wrong: the clock pausing in Pending, the reopen window, history that cannot be edited, per ticket bulk results, and alerts coming back after a reopen.

**What was wrong:** Nothing important.

**What I did about it:** Used it as my checklist for the rest of the week.

## 2. Planning the build

**Goal:** Agree a plan and a stack I could build fast in.

**Prompt:** Two prompts, in order.

1. "Plan the build"
2. "use the typescript express and react and now tell em the exact plan that we will follow and i can write in .md files"

**What came back:** For the first, a plan built on Next.js on Vercel with Neon Postgres, a data model, a lifecycle table, the SLA clock idea (store a due time, key acknowledgements by cycle), its reading of the vague parts of the brief, a six session plan and a cut list. For the second, a detailed plan for Express and React: repo layout, the full schema, the rules, a permissions table, the API routes, the deploy (including having Vercel forward the API path to Render so the cookie stays same site), seed data, sessions, and a list of decisions to log.

**What was wrong:** Two things. The first plan used a stack I am slower in, so I asked for plain Express and React instead. This is decision 1, the one I reversed. Worse, the second answer also wrote the plan straight into the plan file, which is one of the files that gets submitted. I did not want generated text landing in a submitted file without me going through it first.

**What I did about it:** I sent a third prompt, "dont make any change in .md that will be submitted". It put the plan file back to the original template and gave me the plan in chat.

## 3. Setting up a drafts workflow

**Goal:** Keep generated drafts away from the submitted files until I had checked them.

**Prompt:** "create a dummy folder and add it in .gitignore and then add every change there according to that .md file template i will verify then write that data in original.md"

**What came back:** A git ignored dummy folder with drafts of the submission file and the five docs, each following its template, with placeholders wherever only I could answer (my reasons, my time). The real files stayed as templates.

**What was wrong:** Nothing important. A folder from an earlier pass already existed, so the drafts were synced with the code instead of regenerated.

**What I did about it:** This is how I worked from then on: drafts piled up in the ignored folder, and the real files were only written once the drafts matched the code.

## 4. Git housekeeping

**Goal:** Get the history under my own name only, because I am the one answering for every commit in it.

**Prompt:** Three prompts, in order.

1. "commit them dont push yourself as co author"
2. "remove co author from the earlier commit too"
3. "Yes, delete it"

**What came back:** A commit of the React client scaffold under my name with no co author line, plus a note that the earlier server commit still had one. Then it found the line on two commits, not one (the server scaffold and the very first commit), and rewrote the messages to drop it, with the code and dates unchanged and a backup branch kept until I confirmed. Last, it deleted the backup branch and cleaned out the old objects.

**What was wrong:** Nothing in the output. It checked that no remote existed first, so rewriting history affected nobody else, and it confirmed that the final code tree was identical to the backup.

**What I did about it:** Nothing further. A standing rule to leave the co author line out and never push unless I ask was saved for later sessions.

## 5. Session 2: schema, rules and services

**Goal:** Build the rules first: the schema, the append only history, the lifecycle, the SLA clock and the permissions, with tests.

**Prompt:** "start session 2"

**What came back:** The schema and migrations including the append only triggers, the three pure rule modules (transitions, SLA clock, permissions), the ticket services, and 80 tests. Docker was not running on my machine, so it used PGlite for the database tests, which I ended up keeping on purpose.

**What was wrong:** The first database tests checked that Postgres's own message ("append only", "foreign key") appeared in the thrown error. Six of them failed, because Drizzle wraps driver errors as "Failed query" and puts the real error in a cause property.

**What I did about it:** A small test helper that looks at the cause fixed all six. The rule values themselves (the targets of 1h, 4h, 24h and 72h, the 7 day reopen window, and only supervisors closing, and only from Resolved) are the choices in the code as it stands, and the decisions doc explains the ones that took real judgement.

## 6. Sessions 3 to 5: ticket API and page, ticket queue, bulk, CSV, alerts, dashboard, seed

**Goal:** Build everything else in the plan in one sitting, committing after each step.

**Prompt:** "Understand the complete project read all the md files now start building"

**What came back:** It reread the brief, the drafts and my notes, ran the existing tests, then built the rest of the plan, committing after each step (nine commits from the ticket routes through to the Render blueprint). It started Docker, ran the migrations against a real Postgres 16 for the first time, and checked each page in a headless browser as both roles. The suite ended at 134 tests.

**What was wrong:** This session had the most mistakes, which is why it is the longest entry.

1. **Bulk results vanished.** The first ticket queue page kept the per ticket bulk results inside the bulk action bar, which only renders while tickets are selected, and a successful bulk action clears the selection. So the results, the whole point of goal 7, unmounted the moment they arrived.
2. **The edit form would have sent the whole ticket.** It was initialised with the full ticket object, so the PATCH would have included id, status and so on, and the server's strict body validation would answer 422.
3. **A test helper name clash.** The HTTP test helper spread the database helper, which has an "as" function that builds a service context, and then defined its own "as" for HTTP clients, silently replacing it. The ticket queue tests crashed in setup with "Cannot read properties of undefined (reading 'role')".
4. **An unrealistic seed.** The first seed left 30% of unassigned tickets unclaimed forever, so the alerts page showed unassigned tickets that were 55 days old. It showed up on the dashboard screenshot.
5. **A garbled first draft of the alert query builder.** It was nonsense and was rewritten before anything ran.

**What I did about it:** For the first, the results state was moved up to the page. For the second, only the editable fields are passed to the form. For the third, the HTTP helper was renamed clientFor. For the fourth, every unassigned ticket now gets claimed within hours, and only brand new ones stay unassigned. For the fifth, because I did not trust that code after the rewrite, there is now a test that checks the SQL "at risk" window agrees with the TypeScript clock function at the boundaries for every priority. The dashboard definitions (what counts as open, what "resolved this week" means, whether agents see team wide numbers) and the alert visibility rule came out of this session. They are interpretations of the brief that a reviewer could reasonably disagree with, so the decisions doc covers the ones that mattered.

## 7. First pass at the final docs

**Goal:** Get plain first versions of the five docs and the submission file.

**Prompt:** Roughly, not word for word: write the final versions of the five docs and the submission file from the drafts, check every claim against the actual code, keep the template headings, and write them plainly in my voice without marketing language.

**What came back:** The files, built from my drafts and notes and checked against the code, the migrations, the Render blueprint and the Vercel config.

**What was wrong:** The drafts had placeholders for things only I could answer, like why I picked the stack. The deploy also had not happened yet at that point.

**What I did about it:** I asked for the deploy to be described as not done yet rather than written up as if it were live. The placeholders were filled in during the later groups below.

## 8. The final session: requirements check, UI, docs and a deadline

**Goal:** With very little time left, check every requirement, improve the UI, fill in the docs so they read like a person wrote them, and find out how to deploy.

**Prompt:** Two prompts, in order.

1. "read all the md files and check if requirements are implemented and all features are working and after that improve the UI dont ..after that fill all the required md and in that md dont use or to fill the text use the content which looks human generated and do all this in background use multiple agents i have less than half an hour to submit and you tell me how to deploy it ..add all the unnecessary files in gitignore which need not to be submitted" (the original has three punctuation marks that are removed here because this doc avoids them)
2. "meanwhile tell me what all i need to give to you to deploy it i will do that i have less than half hour"

**What came back:** A restyle of the client (badges, tables, SLA row markers, the nav and empty states), the submission docs written, and an extra ignore rule for editor, operating system and tooling files. For the second prompt it listed what I had to create or hand over myself: a hosted database, accounts on the two hosting services and the resulting addresses.

**What was wrong:** Nothing important that I recorded. I had asked for a lot in one message under time pressure, and some of what the docs said about deployment could only be finished once the real addresses existed.

**What I did about it:** The next group.

## 9. Deployment

**Goal:** Get the app live and the repository pushed.

**Prompt:** A run of short prompts. First "do fast whats the status till then can we proceed further", then "can we push now?". After that I gave it the live addresses of the Render API and the Vercel client, one hand off at a time.

**What came back:** A status of what was finished and what was waiting on me. After the addresses were handed over, the Vercel rewrite was pointed at the real Render API and the live address was written into the submission file. The repository on GitHub now tracks my local main branch.

**What was wrong:** Nothing important. The Vercel config forwards the API path to Render, so it could not be finished until I had the real API address.

**What I did about it:** I handed over the addresses once I had them, and the live address is recorded in the submission file.

## 10. The stack write up in decision 1

**Goal:** Make decision 1 honest about the tools I chose, including the ones I did not already know.

**Prompt:** Three prompts, in order.

1. "in the first decision.md about the tech stack what i am suing tell me?"
2. A request to rewrite that answer with honest reasons for the tools I was not familiar with.
3. "add this above answer in decision.md"

**What came back:** A list of every part of the stack and the job each one does, then a rewrite, then a commit that put it into decision 1 as a numbered list. The decision now says plainly that TanStack Query, Drizzle and pg boss were new to me, and why I still picked each one.

**What was wrong:** The reasons needed to be honest about the tools I did not already know, and that is why I asked for the rewrite.

**What I did about it:** The rewrite is in decision 1, and the cost paragraph there repeats the point.

## 11. The job queue

**Goal:** Email the right people an hour after a ticket breaches its SLA, with something that works while nobody has the app open.

**Prompt:** Five prompts, in order.

1. "why have we not implemented queue and how is it better than quque"
2. "i want to implement this feature that if breach is there of 1 hour it will send an email how can i do that"
3. "Yes, build it"
4. "i want to use an queue tell me what we can use and will we deploy and what services we can add"
5. "lets use pg boss implement it tell me what you need then tell me what has changed on ui after that update the architectre and replace the 2 nd decision use humanized language update the md files accordingly"

**What came back:** For the first, an explanation that none of the ten goals needed anything running on a schedule, because alerts and the dashboard are plain queries over a stored due time, and that a job queue adds retries, duplicate protection and scheduling. For the second and third, a plan that used a free GitHub schedule to call a protected endpoint on the API every 10 minutes, a table remembering which breaches were already emailed, and Resend for sending. It was built and tested. For the fourth, a comparison of pg boss, BullMQ with Redis and hosted queues such as QStash, with pg boss recommended because it needs no new service. For the fifth, pg boss with two queues (a sweep and a per ticket email job), the endpoint removed, an hourly health check workflow in its place, a new line on the ticket page showing who was emailed, and the architecture, schema, plan, submission and decision 2 updated.

**What was wrong:** Two things went wrong, and I caught both.

1. The first version of the job queue assumed that giving each email job a unique key was enough to stop duplicates. I checked pg boss against the real Neon database in a scratch schema, and a second job with the same key was accepted. Only the exclusive queue policy refused it.
2. The first deploy of the job queue ran with no email key set. The fallback mailer only logs, so six breaches were recorded as emailed even though nothing was sent.

**What I did about it:** For the first, the email queue now uses the exclusive policy, and the code comment says what each guard does. The notifications table was already a second guard, which is why a duplicate could never have sent two emails. For the second, the job queue now refuses to start in production without an email key, and I cleared the six rows so those breaches could be emailed for real. I left the automated tests on the plain sweep and email functions rather than on pg boss itself, and decision 2 says so.

## 12. Trimming the decisions

**Goal:** Cut the decisions doc down to the ones that took real judgement.

**Prompt:** Two prompts, in order.

1. "how many decisons do we have to add?"
2. "reduce it to 6 and keep mine 2 and other 4 which actually required decision making"

**What came back:** The brief asks for at least five real decisions, including one I reversed. The decisions file was cut to six: the stack (decision 1) and the job queue (decision 2), which are mine, and four that needed real choices, namely storing the SLA due time on the ticket, history being append only in the database, one transaction per ticket in bulk actions, and agents seeing and claiming unassigned tickets. The commit removed about 88 lines.

**What was wrong:** Nothing important. Dropping a decision does mean the reviewer no longer sees that reasoning written up.

**What I did about it:** Kept the cross references between the six so the story still hangs together, as the intro of the decisions doc explains.

## 13. Checking that everything works

**Goal:** Know whether the features and the demo logins really work on the live site, and make the submission say only what is true.

**Prompt:** Three prompts, in order.

1. "are all the features working?"
2. "are all the credentials working?"
3. "update the md file so basically every feature that is written is working?"

**What came back:** A script that sent real requests to the live API as each role, covering all ten goals and the demo accounts. The submission file now says that the live checks only read data or tried actions that should be refused, so the demo data was left alone, and that I had not yet clicked through every screen on the live site as each role.

**What was wrong:** The first version of the live check script guessed the shape of several requests (field names and routes) and reported failures that were not real.

**What I did about it:** I had it read the real routes and rewrite the requests to match, and the false failures went away. The submission file lists the checks I did not do, rather than claiming them.

## 14. Security hardening

**Goal:** Find out whether the app is secure and production ready, then close the gaps that mattered.

**Prompt:** Two prompts, in order.

1. "is the application secured and production level?"
2. "1 ,2,4,6 do them and you can do 8 also simultaneously just undo after you did and for 7 i will ping the url with monitor up give me the url"

The numbers in the second prompt refer to a list of gaps the assistant gave me in its answer to the first: login rate limiting, security headers, password reset and sign up and lockout, CI, the free tier sleeping, and the untested concurrent update case.

**What came back:** An honest list of gaps, then three commits. Accounts are locked for 10 minutes after five wrong passwords in a row, with a new migration and HTTP tests. Both the API (a helmet middleware) and the client (headers in the Vercel config) send security headers. A GitHub Actions workflow typechecks, tests and builds on every push. The concurrent update case was run as a throwaway script against a temporary real Postgres with ten connections: across 20 races between two people resolving the same ticket, exactly one succeeded each time, and across 20 races between a reassignment and a status change the data stayed consistent. For the sleeping free tier, I took the health check address to set up an uptime monitor myself.

**What was wrong:** The lockout is not the same thing as general rate limiting by address, and the concurrency check is not in the permanent test suite, because that suite runs on single connection PGlite. The repo has no copy of the throwaway script. I also cannot show from the repo that the uptime monitor was set up.

**What I did about it:** The submission file says plainly what is covered and lists the concurrency check as a next step, so it is not claimed as a permanent test.

## 15. Rewriting these five docs

**Goal:** Rewrite the five docs so they read more like a person wrote them, with a consistent structure.

**Prompt:** My last prompt asked for the five docs to be rewritten, more humanized and engineered and orchestrated to the given structure. This file is the result for the prompts doc.

**What came back:** This version, with one template for every group, in the order the work happened.

**What was wrong:** An earlier draft of this doc made up two things. It described a mistake about polling the Neon database that never happened, and it gave a time estimate I had no record of.

**What I did about it:** Both were caught and removed. This doc now sticks to what the code and the git history show, and where I could not confirm something I say so.
