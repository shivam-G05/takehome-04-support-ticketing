# Schema

There are six migrations in server/drizzle. The first creates users and sessions, the second turns on the trigram extension, the third creates tickets, collaborators, replies, the timeline and alert acks, the fourth adds the append only triggers, the fifth adds the table that remembers which breach emails were sent, and the sixth adds the login lockout columns to users. pg boss makes its own tables in a separate schema called pgboss when the server starts, and those are not in my migrations. The Drizzle definitions are in server/src/db/schema.ts, and the enums there are built from the same lists the domain code uses, so the rules and the database can't disagree about what a status is.

## Table by table: what columns and types does each one have?

**Enums.** User role is agent or supervisor. Ticket status is new, open, pending, resolved, closed. Priority is low, normal, high, urgent, declared in that order so sorting by priority just works. Category is bug, billing, how to, account, other. Reply author type is agent or customer. Event type covers created, edited, status changed, assigned, collaborator added, collaborator removed, reply added, archived, restored and alert acknowledged.

**users.** An integer identity primary key. Email as text, unique, with a check that it's stored lowercase (the login route lowercases input). Name as text. Password hash as text (bcrypt). Role as the role enum. A created at timestamptz. Failed logins (integer, default 0, with a check that it is never negative) counts wrong passwords since the last good login, and locked until (nullable timestamptz) is set for 10 minutes when it reaches 5.

**sessions.** The id is text: a SHA256 hash of the cookie token, so a database leak doesn't hand out live sessions. A user id (integer, foreign key to users, indexed, and the one foreign key that cascades on delete, since sessions aren't history). Expires at and created at, both timestamptz.

**tickets.** An integer identity id, shown in the UI as #123. Subject as text with a check that it's between 1 and 200 characters. Description as text. Requester name and requester email as text. Priority (enum, default normal), category (enum) and status (enum, default new). Assignee id, a nullable integer pointing at users. Created by, an integer pointing at users. Created at and updated at as timestamptz, set by the service from the "now" it's given. Archived at, nullable timestamptz, null meaning not archived. Closed at, nullable timestamptz, with a check that it's set exactly when the status is closed. Then the clock: SLA cycle (integer, starts at 1, goes up on every reopen), SLA elapsed seconds (integer, time already used this cycle), SLA running since (nullable timestamptz, null while paused or stopped) and SLA due at (nullable timestamptz, with a check that it's null exactly when running since is null). Finally a search text column, generated and stored as the lowercased subject and description joined together.

Ticket indexes: status, assignee, created at, updated at, a trigram GIN index on the search text, and a partial index on the due time covering only tickets that aren't archived and have a running clock.

**ticket collaborators.** Ticket id and user id together form the primary key, both foreign keys. User id is also indexed on its own for "my tickets". Added by (integer, foreign key to users) and added at (timestamptz).

**replies** (append only). Integer identity id. Ticket id (foreign key). Author type (enum). Author id, the agent who wrote it or who logged it on the customer's behalf. Body as text with a check that it isn't blank. An is internal boolean, with a check that a customer reply can't be internal. Created at timestamptz, indexed together with the ticket id.

**ticket events** (append only, the timeline). A bigint identity id, since this is the table that grows fastest. Ticket id and actor id (foreign keys). Type (enum). From value and to value as nullable text, holding old and new status or old and new assignee id. A nullable reply id pointing at replies for reply events. A meta jsonb, default empty object, for small extras like the SLA cycle on an acknowledgement. Created at timestamptz. Indexed on ticket plus created at for the timeline, and on type plus to value plus created at for the dashboard's "resolved per week".

**alert acks.** Ticket id and SLA cycle together form the primary key. Acked by (foreign key to users) and acked at (timestamptz).

**sla notifications.** Ticket id and SLA cycle together form the primary key, so a breach can only ever be emailed once. Recipients as text (the addresses, joined with commas) and sent at (timestamptz). The ticket id is a foreign key that restricts deletes. The email worker inserts the row before it sends, and deletes it again if sending fails.

## Which relationships are one to many, and which are many to many?

One to many: a user to the tickets they're the primary assignee of, a user to the tickets they created, a ticket to its replies, a ticket to its events, a ticket to its alert acks (at most one per SLA cycle), a ticket to its breach emails (at most one per SLA cycle), and a user to their sessions.

Many to many: tickets and users as collaborators, through the ticket collaborators table. A ticket can have any number of collaborators and an agent can collaborate on any number of tickets.

## Which constraints are enforced by the database, and which by application code, and why did you draw the line there?

In the database: foreign keys (restricting deletes on everything that carries history, so nothing with a timeline can vanish, with sessions as the only cascade), the unique email, the check constraints listed above, one ack and one breach email per ticket per cycle via the primary keys, and the triggers that raise on UPDATE, DELETE and TRUNCATE of the timeline and replies.

In the application: who may do what (roles, assignee, collaborator), which status moves are legal, the 7 day reopen window, and the SLA clock maths.

The line is roughly this. The database holds the rules that must be true no matter what code touches the data, especially "history can't be rewritten", which I didn't want a bug or some future endpoint to be able to break. The application holds the rules that need context the database doesn't have (who is asking, what time it is) and that need to explain themselves in a sentence when they refuse something. A trigger error saying "permission denied" isn't a useful message for an agent.

## What did you deliberately denormalise?

1. **The SLA clock on the ticket.** Elapsed seconds, running since and due at could all be worked out from the status change events every time. Storing the due time makes "breaching" and "at risk" a plain indexed comparison with now. The same stored time lets the sweep find tickets that breached an hour ago with one query.
2. **Current status and assignee on the ticket,** even though the full history is in the timeline. The queue filters on them constantly.
3. **The search text column,** generated, so search hits one indexed column instead of two.
4. **Requester name and email on the ticket** instead of a requesters table. Requesters never log in and nothing else needs a requester record. If I added a customer portal this would be the first thing to normalise.

## What would break first if this had 100x the data?

The seed has around 85 tickets, so 100x is roughly 9,000 tickets, maybe 50,000 events, and a few hundred agents. In the order I'd expect it to hurt:

1. **The alert badge.** Every open browser asks for the alert count every 60 seconds, and that query has a NOT EXISTS against alert acks and, for agents, an EXISTS against collaborators. The partial index on due time keeps the candidate set small, but hundreds of agents polling is several queries a second for a number that barely changes. Fix: cache the count per user for half a minute, or push it.
2. **Pagination totals and deep pages.** The queue runs a COUNT with the same filters on every page, and OFFSET gets slower the deeper you go. Fix: cursor pagination on the sort column plus id, and a capped count like "1,000+".
3. **The dashboard.** Several aggregate queries per load, one of them over the events table (the type plus to value plus created at index helps), plus a 60 second poll. Fix: cache it for a minute or keep a small weekly summary table.
4. **Agent visibility.** "Assigned to me, or unassigned, or I'm a collaborator" can't use one index well. At scale I'd split it into a UNION of the three cases or keep a participants table.
5. **Search.** ILIKE on the trigram index is fine at this size, but with millions of rows or very short search terms (trigram needs three characters to use the index properly) I'd move to full text search or a search service.
6. **CSV export.** Built in memory and capped at 5,000 rows. Fix: stream it with a cursor.
