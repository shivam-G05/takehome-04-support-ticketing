/**
 * Demo tickets, written through the real services with a simulated clock, so
 * every timeline, SLA column and acknowledgement is produced by the same rules
 * as in real use (nothing is inserted behind the services' back).
 *
 * Each random ticket has a whole lifecycle planned, but a step only runs if
 * its simulated time is still before `now`. Old tickets therefore end up
 * resolved or closed, and young ones stop part-way (New, Open, Pending) —
 * the mix of states falls out of the ticket's age.
 */
import { TARGET_S } from "../domain/sla.js";
import { CATEGORIES, type Actor, type Category, type Priority } from "../domain/types.js";
import type { Ctx, Database } from "../services/context.js";
import {
  acknowledgeAlert,
  addCollaborator,
  addReply,
  archiveTicket,
  assignTicket,
  changeStatus,
  claimTicket,
  createTicket,
} from "../services/tickets.js";
import { AGENT_REPLIES, CUSTOMER_REPLIES, INTERNAL_NOTES, REQUESTERS, SUBJECTS } from "./content.js";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export type People = { supervisor: Actor; agents: Actor[] };

/** Small deterministic PRNG (mulberry32), so a re-seed produces the same demo. */
export function makeRandom(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    between: (min: number, max: number) => min + next() * (max - min),
    chance: (p: number) => next() < p,
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!,
  };
}
type Random = ReturnType<typeof makeRandom>;

/** One ticket's story on the simulated clock. Stops for good at the first step that would land after `now`. */
class Story {
  private alive = true;
  constructor(
    private readonly db: Database,
    private readonly rand: Random,
    private readonly now: Date,
    readonly ticketId: number,
    private t: Date,
  ) {}

  async step(minMs: number, maxMs: number, actor: Actor, action: (ctx: Ctx, ticketId: number) => Promise<unknown>) {
    if (!this.alive) return false;
    const next = new Date(this.t.getTime() + this.rand.between(minMs, maxMs));
    if (next.getTime() >= this.now.getTime() - MIN) {
      this.alive = false;
      return false;
    }
    this.t = next;
    await action({ db: this.db, actor, now: next }, this.ticketId);
    return true;
  }
}

const reply = (body: string, opts: { internal?: boolean; customer?: boolean } = {}) => (ctx: Ctx, id: number) =>
  addReply(ctx, id, { body, isInternal: opts.internal ?? false, fromCustomer: opts.customer ?? false });
const move = (to: Parameters<typeof changeStatus>[2]) => (ctx: Ctx, id: number) => changeStatus(ctx, id, to);

function weightedPriority(rand: Random): Priority {
  const r = rand.next();
  return r < 0.1 ? "urgent" : r < 0.35 ? "high" : r < 0.8 ? "normal" : "low";
}

async function randomTicket(db: Database, rand: Random, people: People, now: Date, created: Date) {
  const category: Category = rand.pick(CATEGORIES);
  const [subject, description] = rand.pick(SUBJECTS[category]);
  const [requesterName, requesterEmail] = rand.pick(REQUESTERS);
  const priority = weightedPriority(rand);
  const { agents, supervisor } = people;
  let assignee: Actor | null = rand.chance(0.85) ? rand.pick(agents) : null;
  // Agents log tickets too, for themselves; supervisors log and route them.
  const creator = assignee && rand.chance(0.4) ? assignee : supervisor;

  const ticket = await createTicket(
    { db, actor: creator, now: created },
    { subject, description, requesterName, requesterEmail, priority, category, assigneeId: assignee?.id ?? null },
  );
  const s = new Story(db, rand, now, ticket.id, created);
  const target = TARGET_S[priority] * 1000;

  if (!assignee) {
    // Someone picks it up within a few hours; only very new tickets stay unassigned.
    const claimer = rand.pick(agents);
    if (!(await s.step(10 * MIN, 4 * HOUR, claimer, (ctx, id) => claimTicket(ctx, id)))) return;
    assignee = claimer;
  }
  const owner = assignee;

  await s.step(5 * MIN, 0.7 * target, owner, move("open"));
  await s.step(MIN, 20 * MIN, owner, reply(rand.pick(AGENT_REPLIES)));

  if (rand.chance(0.2)) {
    const helper = rand.pick(agents.filter((a) => a.id !== owner.id));
    await s.step(10 * MIN, 2 * HOUR, owner, (ctx, id) => addCollaborator(ctx, id, helper.id));
    await s.step(5 * MIN, HOUR, helper, reply(rand.pick(INTERNAL_NOTES), { internal: true }));
  }

  let worker = owner;
  if (rand.chance(0.1)) {
    const next = rand.pick(agents.filter((a) => a.id !== owner.id));
    if (await s.step(30 * MIN, 6 * HOUR, supervisor, (ctx, id) => assignTicket(ctx, id, next.id))) worker = next;
  }

  if (rand.chance(0.5)) {
    await s.step(MIN, 10 * MIN, worker, move("pending"));
    await s.step(2 * HOUR, 2 * DAY, worker, reply(rand.pick(CUSTOMER_REPLIES), { customer: true })); // back to Open
    await s.step(10 * MIN, 3 * HOUR, worker, reply(rand.pick(AGENT_REPLIES)));
  }

  await s.step(30 * MIN, 1.3 * target, worker, move("resolved"));
  if (rand.chance(0.75)) await s.step(DAY, 4 * DAY, supervisor, move("closed"));
  if (rand.chance(0.1)) {
    await s.step(HOUR, 2 * DAY, worker, reply("This is happening again since yesterday.", { customer: true }));
    await s.step(MIN, 30 * MIN, worker, move("open"));
    await s.step(HOUR, 1.2 * target, worker, move("resolved"));
  }
}

/** Hand-made tickets, anchored to `now`, so every interesting case is on screen right after seeding. */
async function showcase(db: Database, people: People, now: Date) {
  const [jordan, riley, sam, taylor] = people.agents as [Actor, Actor, Actor, Actor];
  const sup = people.supervisor;
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const as = (actor: Actor, when: Date): Ctx => ({ db, actor, now: when });
  const make = async (
    when: Date,
    fields: { subject: string; description: string; priority: Priority; category: Category },
    assignee: Actor | null,
    [requesterName, requesterEmail] = REQUESTERS[0]!,
  ) => (await createTicket(as(sup, when), { ...fields, requesterName, requesterEmail, assigneeId: assignee?.id ?? null })).id;

  // At risk: urgent, 50 minutes into a 1-hour target.
  const atRisk = await make(ago(50 * MIN), { subject: "Checkout returns 500 for EU customers", description: "Every EU card payment fails with a server error since the last deploy.", priority: "urgent", category: "bug" }, jordan, REQUESTERS[5]);
  await changeStatus(as(jordan, ago(45 * MIN)), atRisk, "open");
  await addReply(as(jordan, ago(44 * MIN)), atRisk, { body: "We're on it — escalated to engineering.", isInternal: false, fromCustomer: false });
  await addCollaborator(as(jordan, ago(40 * MIN)), atRisk, riley.id);
  await addReply(as(riley, ago(30 * MIN)), atRisk, { body: "Payment provider logs show a currency mismatch.", isInternal: true, fromCustomer: false });

  // Breached: high priority, open for 6 hours against a 4-hour target.
  const breached = await make(ago(6 * HOUR), { subject: "SSO login loop after Okta update", description: "After Okta pushed an update, users bounce between our login page and Okta forever.", priority: "high", category: "account" }, riley, REQUESTERS[2]);
  await changeStatus(as(riley, ago(5.5 * HOUR)), breached, "open");
  await addReply(as(riley, ago(5.4 * HOUR)), breached, { body: "Waiting on a SAML trace from the customer's IT team.", isInternal: true, fromCustomer: false });

  // Breached but acknowledged: gone from the alert list, still counted as breaching on the dashboard.
  const acked = await make(ago(30 * HOUR), { subject: "Invoices missing the tax line", description: "Invoices generated this month don't show the VAT line.", priority: "normal", category: "billing" }, sam, REQUESTERS[6]);
  await changeStatus(as(sam, ago(29 * HOUR)), acked, "open");
  await acknowledgeAlert(as(sam, ago(5 * HOUR)), acked);

  // Reopened: breached and acknowledged in cycle 1, resolved, closed, reopened — and breaching again in cycle 2.
  const reopened = await make(ago(6 * DAY), { subject: "Password reset emails arrive hours late", description: "Reset emails take 2-3 hours to arrive, so the links have expired.", priority: "normal", category: "account" }, taylor, REQUESTERS[3]);
  await changeStatus(as(taylor, ago(6 * DAY - 15 * MIN)), reopened, "open");
  await acknowledgeAlert(as(taylor, ago(5 * DAY - HOUR)), reopened);
  await changeStatus(as(taylor, ago(5 * DAY - 2 * HOUR)), reopened, "resolved");
  await changeStatus(as(sup, ago(3 * DAY)), reopened, "closed");
  await addReply(as(taylor, ago(26 * HOUR + 5 * MIN)), reopened, { body: "It's happening again — the email took 3 hours today.", isInternal: false, fromCustomer: true });
  await changeStatus(as(taylor, ago(26 * HOUR)), reopened, "open");

  // Pending: well past its 4-hour target in wall time, but the clock is paused, so no alert.
  const pending = await make(ago(20 * HOUR), { subject: "Bulk import fails on row 1,200", description: "The contacts import stops at row 1,200 with 'invalid value'.", priority: "high", category: "how_to" }, jordan, REQUESTERS[8]);
  await changeStatus(as(jordan, ago(19 * HOUR)), pending, "open");
  await addReply(as(jordan, ago(18.5 * HOUR)), pending, { body: "Could you send us the file (or just rows 1,195-1,205)?", isInternal: false, fromCustomer: false });
  await changeStatus(as(jordan, ago(18.4 * HOUR)), pending, "pending");

  // Unassigned and urgent: waiting for someone to pick it up.
  await make(ago(20 * MIN), { subject: "Payment page down for all customers", description: "Nobody can reach the payment page; it times out.", priority: "urgent", category: "bug" }, null, REQUESTERS[9]);
}

export async function seedDemoTickets(db: Database, people: People, now: Date, { count = 80, seed = 2026 } = {}) {
  const rand = makeRandom(seed);
  const span = 63 * DAY; // nine weeks, so the eight-week chart is full
  const starts = Array.from({ length: count }, () => new Date(now.getTime() - rand.between(30 * MIN, span))).sort(
    (a, b) => a.getTime() - b.getTime(),
  );
  for (const created of starts) await randomTicket(db, rand, people, now, created);

  // A couple of duplicates archived by the supervisor: out of every default view, history kept.
  const dupe = await createTicket(
    { db, actor: people.supervisor, now: new Date(now.getTime() - 10 * DAY) },
    { subject: "Charged twice for the November invoice (duplicate)", description: "Same as the earlier ticket from this customer.", requesterName: "Dana Whitfield", requesterEmail: "dana@northwind.example", priority: "normal", category: "billing" },
  );
  await archiveTicket({ db, actor: people.supervisor, now: new Date(now.getTime() - 10 * DAY + HOUR) }, dupe.id);

  await showcase(db, people, now);
}
