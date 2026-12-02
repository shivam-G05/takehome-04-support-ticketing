import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./http";
import type { Category, Priority, Sla, TicketStatus, UserRef } from "./types";

export type QueueItem = {
  id: number;
  subject: string;
  status: TicketStatus;
  priority: Priority;
  category: Category;
  requesterName: string;
  requesterEmail: string;
  assignee: UserRef | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  sla: Sla;
};

export type QueueResponse = { items: QueueItem[]; total: number; page: number; pageSize: number };

/** `query` is the URL query string as the server expects it, e.g. "status=open&page=2". */
export function useQueue(query: string) {
  return useQuery({
    queryKey: ["tickets", "list", query],
    queryFn: () => api<QueueResponse>(`/tickets?${query}`),
    // Keep showing the previous page while the next one loads, instead of flashing empty.
    placeholderData: keepPreviousData,
  });
}

export type BulkResult = { ticketId: number; ok: true } | { ticketId: number; ok: false; reason: string };
export type BulkResponse = { results: BulkResult[]; succeeded: number; failed: number };
export type BulkCommand = { action: "close"; ticketIds: number[] } | { action: "assign"; ticketIds: number[]; assigneeId: number };

export function useBulk() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (cmd: BulkCommand) => api<BulkResponse>("/tickets/bulk", { method: "POST", body: cmd }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["tickets"] });
      void qc.invalidateQueries({ queryKey: ["alerts"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}
