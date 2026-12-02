/**
 * Bulk reassign and bulk close. Each ticket goes through the normal
 * single-ticket service in its own transaction, so:
 * - one refusal doesn't roll back the others, and
 * - the refusal reason is exactly what you'd get acting on that ticket alone.
 */
import { z } from "zod";
import { HttpError } from "../lib/http-error.js";
import type { Ctx } from "./context.js";
import { assignTicket, changeStatus } from "./tickets.js";

const TicketIds = z
  .array(z.number().int().positive())
  .min(1, "Select at least one ticket.")
  .max(100, "Select at most 100 tickets at a time.")
  .transform((ids) => [...new Set(ids)]);

export const BulkCommand = z.discriminatedUnion("action", [
  z.object({ action: z.literal("assign"), ticketIds: TicketIds, assigneeId: z.number().int().positive() }).strict(),
  z.object({ action: z.literal("close"), ticketIds: TicketIds }).strict(),
]);
export type BulkCommand = z.infer<typeof BulkCommand>;

export type BulkResult = { ticketId: number; ok: true } | { ticketId: number; ok: false; reason: string };

export async function runBulk(ctx: Ctx, command: BulkCommand): Promise<BulkResult[]> {
  const results: BulkResult[] = [];
  // Sequential on purpose: small batches, and it keeps lock order predictable.
  for (const ticketId of command.ticketIds) {
    try {
      if (command.action === "assign") await assignTicket(ctx, ticketId, command.assigneeId);
      else await changeStatus(ctx, ticketId, "closed");
      results.push({ ticketId, ok: true });
    } catch (error) {
      if (error instanceof HttpError) {
        results.push({ ticketId, ok: false, reason: error.message });
      } else {
        // Earlier tickets are already committed, so a 500 here would hide what
        // happened. Report this ticket as failed (its transaction rolled back) and go on.
        console.error(`bulk ${command.action} failed on ticket ${ticketId}`, error);
        results.push({ ticketId, ok: false, reason: "Unexpected server error; this ticket was not changed." });
      }
    }
  }
  return results;
}
