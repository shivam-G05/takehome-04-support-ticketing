# Schema

There are six migrations in server/drizzle: users and sessions, the trigram extension, tickets with their replies, timeline and acknowledgements, the append only triggers, the breach email table, and the login lockout columns. The Drizzle definitions are in server/src/db/schema.ts, and the enums there are built from the same lists the domain code uses for roles, statuses, priorities and categories, so the rules and the database can't disagree about what a status is. pg boss, the job queue, creates its own tables in a separate schema called pgboss when the server starts. They are not in my migrations and are not described here.

## Table by table: what columns and types does each one have?

Every table below is in the public schema. All timestamps are timestamp with time zone. "Not null" is stated explicitly, and anything not marked as nullable is not null. Enum values are listed once here and not repeated per table. User role is agent or supervisor. Ticket status is new, open, pending, resolved or closed. Priority is low, normal, high or urgent, declared in that order so sorting by priority works. Category is bug, billing, how to, account or other. Reply author type is agent or customer. Event type is one of created, edited, status changed, assigned, collaborator added, collaborator removed, reply added, archived, restored or alert acknowledged.

**Users.** In column order:

1. ID, integer, generated always as identity, primary key.
2. Email, text, unique, with a check that it equals its own lowercase form. The login route lowercases input before it looks anyone up.
3. Name, text.
4. Password hash, text. It holds a bcrypt hash.
5. Role, the user role enum.
6. Created at, default now.
7. Failed logins, integer, default 0, with a check that it is never negative. It counts wrong passwords since the last good login or lockout.
8. Locked until, nullable. When failed logins reaches 5 the application sets this to 10 minutes ahead. Null means not locked.

**Sessions.** In column order:

1. ID, text, primary key. It is the SHA256 hash of the cookie token, so a leaked sessions table can't be replayed as cookies.
2. User ID, integer, foreign key to users, cascades on delete. It is the only cascading foreign key in the schema, because sessions are not history.
3. Expires at.
4. Created at, default now.

**Tickets.** In column order:

1. ID, integer, generated always as identity, primary key. The UI shows it as #123.
2. Subject, text, with a check that its length is between 1 and 200 characters.
3. Description, text.
4. Requester name, text.
5. Requester email, text.
6. Priority, enum, default normal.
7. Category, enum, no default.
8. Status, enum, default new.
9. Assignee ID, nullable integer, foreign key to users, restrict on delete.
10. Created by, integer, foreign key to users, restrict on delete.
11. Created at, default now.
12. Updated at, default now. The service sets it from the "now" it is given on every change.
13. Archived at, nullable. Null means not archived.
14. Closed at, nullable, with a check that it is set exactly when the status is closed.
15. SLA cycle, integer, default 1, with a check that it is at least 1. It goes up by one on every reopen.
16. SLA elapsed seconds, integer, default 0, with a check that it is never negative. It is the time already used in this cycle.
17. SLA running since, nullable. Null while the response clock is paused or stopped.
18. SLA due at, nullable, with a check that it is null exactly when SLA running since is null.
19. Search text, text, generated always and stored, defined as the lowercased subject and description joined with a space. Nothing writes to it.

**Ticket collaborators.** In column order:

1. Ticket ID, integer, foreign key to tickets, restrict on delete.
2. User ID, integer, foreign key to users, restrict on delete.
3. Added by, integer, foreign key to users, restrict on delete.
4. Added at, default now.

The primary key is ticket ID and user ID together. This is the one history adjacent table that is not append only: removing a collaborator deletes the row, and the removal is recorded in the timeline.

**Replies.** Append only. In column order:

1. ID, integer, generated always as identity, primary key.
2. Ticket ID, foreign key to tickets, restrict on delete.
3. Author type, enum.
4. Author ID, integer, foreign key to users, restrict on delete. It is always an agent: either the agent who wrote the reply or the agent who logged it on the customer's behalf.
5. Body, text, with a check that it is not blank after trimming.
6. Is internal, boolean, default false, with a check that a customer reply can't be internal.
7. Created at, default now.

**Ticket events.** Append only, and it is the timeline. In column order:

1. ID, bigint, generated always as identity, primary key. It is bigint because this is the table that grows fastest.
2. Ticket ID, integer, foreign key to tickets, restrict on delete.
3. Actor ID, integer, foreign key to users, restrict on delete.
4. Type, enum.
5. From value, nullable text.
6. To value, nullable text. Together these hold the old and new status for a status change, or the old and new user ID for assignment and collaborator events. They are text, so they carry no foreign key.
7. Reply ID, nullable integer, foreign key to replies, restrict on delete. It is set for reply events.
8. Meta, jsonb, default an empty object. It holds small extras such as the SLA cycle on an acknowledgement or a reopened flag on a status change.
9. Created at, default now.

**Alert acks.** In column order:

1. Ticket ID, integer, foreign key to tickets, restrict on delete.
2. SLA cycle, integer.
3. Acked by, integer, foreign key to users, restrict on delete.
4. Acked at, default now.

The primary key is ticket ID and SLA cycle together, so there is at most one acknowledgement per ticket per cycle.

**SLA notifications.** This is the table that remembers which breach emails went out. In column order:

1. Ticket ID, integer, foreign key to tickets, restrict on delete.
2. SLA cycle, integer.
3. Recipients, text. It holds the addresses joined with a comma and a space.
4. Sent at, default now.

The primary key is ticket ID and SLA cycle together, so a breach can only be emailed once. The email job inserts the row first, does nothing if the row already exists, then sends, and deletes the row again if sending fails so the queue can retry.

**Indexes.** Besides the primary keys and the unique email index, there are these:

1. Sessions by user ID, to find or end all of one user's sessions.
2. Tickets by status, tickets by assignee, tickets by created at and tickets by updated at, for the ticket queue's filters and sort orders.
3. A trigram GIN index on tickets search text, for the search box. It serves a case insensitive contains match.
4. A partial index on tickets SLA due at, covering only rows where archived at is null and SLA due at is not null. The alert list, the alert count, the dashboard's breaching numbers and the breach sweep all compare the due time with now, and only live tickets with a running clock can match.
5. Ticket collaborators by user ID, for "my tickets" and for the agent visibility rule.
6. Replies by ticket ID and created at, for loading a ticket's conversation in order.
7. Ticket events by ticket ID and created at, for one ticket's timeline.
8. Ticket events by type, to value and created at, for the dashboard's resolved per week count.

## Which relationships are one to many, and which are many to many?

Most of them are one to many:

1. One user to the tickets they are the assignee of, and one user to the tickets they created.
2. One ticket to its replies, and one ticket to its timeline events.
3. One ticket to its alert acknowledgements, at most one per SLA cycle.
4. One ticket to its breach emails, at most one per SLA cycle.
5. One user to their sessions.
6. One reply to at most one timeline event. The reply ID on an event is nullable and only reply events use it.

There is one many to many: tickets and users as collaborators, through the ticket collaborators table. A ticket can have any number of collaborators and an agent can collaborate on any number of tickets. The assignee is not a collaborator on the same ticket: when someone becomes the assignee, the service removes their collaborator row in the same transaction and logs it.

## Which constraints are enforced by the database, and which by application code, and why did you draw the line there?

The database holds every rule that must be true whatever code touches the data. The application holds every rule that needs context the database doesn't have, or that has to explain a refusal in a sentence.

**In the database.**

1. Foreign keys. All of them restrict deletes except sessions, so nothing that carries history can vanish. Tickets are archived, never deleted.
2. Unique email, plus the check that it is lowercase.
3. Checks on the row itself: subject length, closed at matching the closed status, the two SLA clock columns being null together, SLA counters in range, failed logins not negative, reply body not blank, and customer replies never internal.
4. Primary keys on ticket and SLA cycle for acknowledgements and breach emails, which make "once per cycle" a database fact.
5. Triggers that raise an error on update, delete and truncate of ticket events and replies. The error uses the restrict violation code and carries a hint saying history can only be added to. This is the line I care about most, because I didn't want a bug or a future endpoint to be able to rewrite history. The limit is that the table owner could still disable the triggers by hand. They protect against application code, not against someone with schema rights.

**In the application.**

1. Who may do what: roles, the assignee, collaborators, and the 404 for tickets an agent can't see.
2. Which status moves are legal, and the 7 day reopen window for closed tickets.
3. The response clock maths in the domain code, and the rule that tickets and collaborations only go to agents, not supervisors.
4. Request validation, and the 5 wrong password limit with its 10 minute lockout. The database stores the counter and the lock time but doesn't act on them.

**Why the line is there.** A trigger error saying the table is append only is the right answer for a bug, but it is a poor message for an agent. A refused status change needs to say which move is illegal and why. Those rules also depend on who is asking and what time it is, which the database doesn't know. The SQL for who can see a ticket duplicates the permission rule in code, and a test checks that the two agree.

**Concurrency.** Every ticket change runs in a transaction that first loads the ticket with a row lock, so two people acting on the same ticket are serialised and the second sees the first one's result. The 147 server tests run on PGlite, an in memory Postgres with one connection, so they can't exercise lock contention. I checked it once by hand on a real Postgres with multiple connections: racing updates were serialised and exactly one won in 20 of 20 races. That check is not part of the suite, so nothing guards it against regression.

## What did you deliberately denormalise?

1. **The response clock on the ticket.**
   **Duplicated:** SLA elapsed seconds, SLA running since and SLA due at, all derivable by replaying the status change events. **Why:** "breaching" and "at risk" become a plain indexed comparison of the due time with now, and the breach sweep can find tickets that breached an hour ago with one query. Decision 3 in decisions.md has the longer reasoning. **Kept consistent by:** the one function that changes status computes the new clock and writes it in the same transaction as the status change and its timeline event, after taking the ticket row lock. A check constraint also forces the due time and running since to be null together. **Cost:** the clock columns and the event history can in principle drift apart, and only tests and that one code path stop it. Any new way of changing status has to go through the same function.
2. **Current status, assignee, closed at and updated at on the ticket,** although the timeline holds the full history.
   **Why:** the ticket queue filters and sorts on them constantly. **Kept consistent by:** the same transaction and row lock. The closed at check ties it to the status in the database. **Cost:** two copies of the truth. Updated at is set by the service from the request's "now", not by a trigger, so a direct SQL update would not move it.
3. **The search text column.**
   **Duplicated:** the subject and description, lowercased and joined. **Why:** one indexed column instead of searching two. **Kept consistent by:** it is generated and stored by Postgres, so it can't be out of date. **Cost:** the text is stored twice on every ticket, and the trigram index on top of it is large and slows every insert and edit.
4. **Requester name and email on the ticket,** instead of a requesters table.
   **Why:** requesters never log in and nothing else needs a requester record. **Kept consistent by:** nothing, because nothing else refers to a requester. A customer who writes in twice has two copies of their details. **Cost:** no way to see all tickets from one customer by anything but matching the email text. If I added a customer portal this is the first thing I would normalise.
5. **Old and new values on timeline events as text.**
   **Duplicated:** the status or user ID the ticket had before and after. **Why:** the timeline reads in one query, without joining to anything that may have changed since. **Kept consistent by:** events are append only and written in the same transaction as the change. **Cost:** user IDs stored as text have no foreign key, so the database can't catch a wrong one.
6. **Breach email recipients as one text column.**
   **Duplicated:** the addresses that were emailed, taken from users at the time. **Why:** a record of who was told, even if people are reassigned or change their address later. **Kept consistent by:** it is written once and never updated. **Cost:** it can't be queried by recipient without string matching.

## What would break first if this had 100x the data?

The demo data is 87 tickets and five users, four of them agents. At 100x that is about 8,700 tickets, tens of thousands of events and several hundred agents. That is still small for Postgres, so every size below is my estimate from reading the queries, not something I measured. In the order I expect it to hurt:

1. **The alert badge.**
   **Breaks at:** a few hundred agents with the app open, which is a few requests a second. **Why:** every open browser asks for the alert count every 60 seconds. The query has a not exists check against alert acks and, for agents, an exists check against collaborators. The partial index on due time keeps the candidate set small, but it is still many queries for a number that rarely changes. **Fix:** cache the count per user for about 30 seconds, or push changes to the browser instead of polling.
2. **Pagination totals and deep pages.**
   **Breaks at:** tens of thousands of tickets with no filter. **Why:** the ticket queue counts all matching rows on every page, and offset paging gets slower the deeper you go. **Fix:** cursor pagination on the sort column plus ID, and a capped count that shows "1,000+".
3. **The dashboard.**
   **Breaks at:** hundreds of thousands of events. **Why:** each load runs several aggregates, one of them over ticket events, and every open dashboard repeats them each minute. The type, to value and created at index helps but the count distinct still reads every resolved event in the window. **Fix:** cache the result for a minute, or keep a small weekly summary table updated as tickets resolve.
4. **Agent visibility.**
   **Breaks at:** about the same size as the ticket queue totals, when the planner stops using one index well. **Why:** "assigned to me, or unassigned, or I collaborate on it" is an or across three conditions, which no single index serves. **Fix:** split it into a union of the three cases, or keep a participants table that holds one row per agent and ticket.
5. **Search.**
   **Breaks at:** millions of tickets, or very short search terms. **Why:** a trigram index needs about three characters to be useful, and a contains match on a large index returns many candidates to recheck. **Fix:** Postgres full text search, or a search service.
6. **CSV export.**
   **Breaks at:** any export over 5,000 rows, which it already cuts off. **Why:** it builds the file in memory. **Fix:** stream it from a database cursor and drop the cap.
7. **The ticket events table.**
   **Breaks at:** tens of millions of rows, well past 100x here. **Why:** it only grows, and the append only triggers rule out pruning rows with a plain delete. **Fix:** partition it by month and archive old partitions. That needs a decision about the triggers, since they also block truncate.
