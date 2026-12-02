/**
 * HTTP for single tickets. Routes only validate input, build the service
 * context and shape the response; every rule lives in the services/domain.
 */
import { Router, type Request } from "express";
import { z } from "zod";
import type { AppDeps } from "../app.js";
import { CATEGORIES, PRIORITIES, STATUSES } from "../domain/types.js";
import { currentUser, requireAuth } from "../middleware/auth.js";
import { toCsv } from "../lib/csv.js";
import { BulkCommand, runBulk } from "../services/bulk.js";
import type { Ctx } from "../services/context.js";
import { exportQueue, listQueue, QueueFilters, QueuePage } from "../services/queue.js";
import { getReplies, getTicketDetail, getTimeline } from "../services/ticket-views.js";
import {
  acknowledgeAlert,
  addCollaborator,
  addReply,
  archiveTicket,
  assignTicket,
  changeStatus,
  claimTicket,
  createTicket,
  removeCollaborator,
  restoreTicket,
  updateTicket,
} from "../services/tickets.js";

const Id = z.coerce.number().int().positive();

const TicketFields = z.object({
  subject: z.string().trim().min(1, "Subject is required.").max(200),
  description: z.string().trim().min(1, "Description is required.").max(10_000),
  requesterName: z.string().trim().min(1, "Requester name is required.").max(200),
  requesterEmail: z.string().trim().toLowerCase().email("Requester email must be a valid email address."),
  priority: z.enum(PRIORITIES),
  category: z.enum(CATEGORIES),
});

const CreateBody = TicketFields.extend({ assigneeId: Id.nullable().optional() }).strict();
// .strict(): status, assignee and archive have their own endpoints and rules,
// so they can't sneak in through an edit.
const EditBody = TicketFields.partial().strict();
const StatusBody = z.object({ to: z.enum(STATUSES) }).strict();
const AssignBody = z.object({ assigneeId: Id }).strict();
const CollaboratorBody = z.object({ userId: Id }).strict();
const ReplyBody = z
  .object({
    body: z.string().trim().min(1, "A reply needs a message.").max(20_000),
    isInternal: z.boolean().default(false),
    fromCustomer: z.boolean().default(false),
  })
  .strict();

export function ticketRoutes({ db }: AppDeps) {
  const router = Router();
  router.use(requireAuth(db));

  const ctx = (req: Request): Ctx => ({ db, actor: currentUser(req), now: new Date() });
  const ticketId = (req: Request) => Id.parse(req.params.id);

  /** Every successful change answers with the ticket as it now is. */
  async function respondWithTicket(req: Request, id: number) {
    return { ticket: await getTicketDetail(ctx(req), id) };
  }

  // --- The queue (registered before /:id so "export.csv" isn't read as an id) ---

  router.get("/", async (req, res) => {
    const { actor, now } = ctx(req);
    res.json(await listQueue(db, actor, QueueFilters.parse(req.query), QueuePage.parse(req.query), now));
  });

  router.get("/export.csv", async (req, res) => {
    const { actor, now } = ctx(req);
    const { rows, truncated } = await exportQueue(db, actor, QueueFilters.parse(req.query), now);
    const csv = toCsv(
      ["id", "subject", "status", "priority", "category", "requester_name", "requester_email", "assignee",
        "created_at", "updated_at", "sla_health", "sla_due_at", "archived_at"],
      rows.map((t) => [t.id, t.subject, t.status, t.priority, t.category, t.requesterName, t.requesterEmail,
        t.assignee?.name, t.createdAt, t.updatedAt, t.sla.health, t.sla.dueAt, t.archivedAt]),
    );
    const stamp = now.toISOString().slice(0, 16).replace(/[-:T]/g, "");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="tickets-${stamp}.csv"`);
    if (truncated) res.setHeader("X-Export-Truncated", "true");
    res.send(csv);
  });

  /** Per-ticket results: 200 even when some (or all) tickets were refused. */
  router.post("/bulk", async (req, res) => {
    const results = await runBulk(ctx(req), BulkCommand.parse(req.body));
    res.json({
      results,
      succeeded: results.filter((r) => r.ok).length,
      failed: results.filter((r) => !r.ok).length,
    });
  });

  // --- One ticket ---

  router.post("/", async (req, res) => {
    const ticket = await createTicket(ctx(req), CreateBody.parse(req.body));
    res.status(201).json(await respondWithTicket(req, ticket.id));
  });

  router.get("/:id", async (req, res) => {
    res.json(await respondWithTicket(req, ticketId(req)));
  });

  router.patch("/:id", async (req, res) => {
    const id = ticketId(req);
    await updateTicket(ctx(req), id, EditBody.parse(req.body));
    res.json(await respondWithTicket(req, id));
  });

  router.post("/:id/status", async (req, res) => {
    const id = ticketId(req);
    await changeStatus(ctx(req), id, StatusBody.parse(req.body).to);
    res.json(await respondWithTicket(req, id));
  });

  router.post("/:id/assign", async (req, res) => {
    const id = ticketId(req);
    await assignTicket(ctx(req), id, AssignBody.parse(req.body).assigneeId);
    res.json(await respondWithTicket(req, id));
  });

  router.post("/:id/claim", async (req, res) => {
    const id = ticketId(req);
    await claimTicket(ctx(req), id);
    res.json(await respondWithTicket(req, id));
  });

  router.post("/:id/collaborators", async (req, res) => {
    const id = ticketId(req);
    await addCollaborator(ctx(req), id, CollaboratorBody.parse(req.body).userId);
    res.json(await respondWithTicket(req, id));
  });

  router.delete("/:id/collaborators/:userId", async (req, res) => {
    const id = ticketId(req);
    await removeCollaborator(ctx(req), id, Id.parse(req.params.userId));
    res.json(await respondWithTicket(req, id));
  });

  router.post("/:id/archive", async (req, res) => {
    const id = ticketId(req);
    await archiveTicket(ctx(req), id);
    res.json(await respondWithTicket(req, id));
  });

  router.post("/:id/restore", async (req, res) => {
    const id = ticketId(req);
    await restoreTicket(ctx(req), id);
    res.json(await respondWithTicket(req, id));
  });

  router.post("/:id/acknowledge-alert", async (req, res) => {
    const id = ticketId(req);
    await acknowledgeAlert(ctx(req), id);
    res.json(await respondWithTicket(req, id));
  });

  router.get("/:id/replies", async (req, res) => {
    res.json({ replies: await getReplies(ctx(req), ticketId(req)) });
  });

  router.post("/:id/replies", async (req, res) => {
    const id = ticketId(req);
    const reply = await addReply(ctx(req), id, ReplyBody.parse(req.body));
    res.status(201).json({ reply, ...(await respondWithTicket(req, id)) });
  });

  router.get("/:id/timeline", async (req, res) => {
    res.json({ events: await getTimeline(ctx(req), ticketId(req)) });
  });

  return router;
}
