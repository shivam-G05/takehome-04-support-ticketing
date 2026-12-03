import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./http";
import type { Reply, TeamMember, TicketDetail, TicketFields, TicketStatus, TimelineEntry } from "./types";

export const ticketKeys = {
  all: ["tickets"] as const,
  detail: (id: number) => ["tickets", "detail", id] as const,
  replies: (id: number) => ["tickets", "replies", id] as const,
  timeline: (id: number) => ["tickets", "timeline", id] as const,
};

export function useTeam() {
  return useQuery({
    queryKey: ["users"],
    queryFn: async () => (await api<{ users: TeamMember[] }>("/users")).users,
    staleTime: 5 * 60_000,
  });
}

export function useTicket(id: number) {
  return useQuery({
    queryKey: ticketKeys.detail(id),
    queryFn: async () => (await api<{ ticket: TicketDetail }>(`/tickets/${id}`)).ticket,
    // While the clock runs, re-ask so the health badge and the actions stay current.
    refetchInterval: (query) => (query.state.data?.sla.dueAt ? 10_000 : false),
  });
}

export function useReplies(id: number) {
  return useQuery({
    queryKey: ticketKeys.replies(id),
    queryFn: async () => (await api<{ replies: Reply[] }>(`/tickets/${id}/replies`)).replies,
  });
}

export function useTimeline(id: number) {
  return useQuery({
    queryKey: ticketKeys.timeline(id),
    queryFn: async () => (await api<{ events: TimelineEntry[] }>(`/tickets/${id}/timeline`)).events,
  });
}

export function useCreateTicket() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: TicketFields & { assigneeId?: number | null }) =>
      api<{ ticket: TicketDetail }>("/tickets", { method: "POST", body: input }),
    onSuccess: ({ ticket }) => {
      qc.setQueryData(ticketKeys.detail(ticket.id), ticket);
      void qc.invalidateQueries({ queryKey: ticketKeys.all });
      void qc.invalidateQueries({ queryKey: ["alerts"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

/** Everything one can do to a ticket. Each call answers with the ticket as it now is. */
export type TicketCommand =
  | { kind: "edit"; patch: Partial<TicketFields> }
  | { kind: "status"; to: TicketStatus }
  | { kind: "assign"; assigneeId: number }
  | { kind: "claim" }
  | { kind: "addCollaborator"; userId: number }
  | { kind: "removeCollaborator"; userId: number }
  | { kind: "reply"; body: string; isInternal: boolean; fromCustomer: boolean }
  | { kind: "archive" }
  | { kind: "restore" }
  | { kind: "acknowledgeAlert" };

function send(id: number, cmd: TicketCommand) {
  const base = `/tickets/${id}`;
  type R = { ticket: TicketDetail };
  switch (cmd.kind) {
    case "edit":
      return api<R>(base, { method: "PATCH", body: cmd.patch });
    case "status":
      return api<R>(`${base}/status`, { method: "POST", body: { to: cmd.to } });
    case "assign":
      return api<R>(`${base}/assign`, { method: "POST", body: { assigneeId: cmd.assigneeId } });
    case "claim":
      return api<R>(`${base}/claim`, { method: "POST" });
    case "addCollaborator":
      return api<R>(`${base}/collaborators`, { method: "POST", body: { userId: cmd.userId } });
    case "removeCollaborator":
      return api<R>(`${base}/collaborators/${cmd.userId}`, { method: "DELETE" });
    case "reply":
      return api<R>(`${base}/replies`, {
        method: "POST",
        body: { body: cmd.body, isInternal: cmd.isInternal, fromCustomer: cmd.fromCustomer },
      });
    case "archive":
      return api<R>(`${base}/archive`, { method: "POST" });
    case "restore":
      return api<R>(`${base}/restore`, { method: "POST" });
    case "acknowledgeAlert":
      return api<R>(`${base}/acknowledge-alert`, { method: "POST" });
  }
}

export function useTicketCommand(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (cmd: TicketCommand) => send(id, cmd),
    onSuccess: ({ ticket }) => {
      qc.setQueryData(ticketKeys.detail(id), ticket);
      // Anything else that might show this ticket is now stale.
      void qc.invalidateQueries({ queryKey: ticketKeys.replies(id) });
      void qc.invalidateQueries({ queryKey: ticketKeys.timeline(id) });
      void qc.invalidateQueries({ queryKey: ["tickets", "list"] });
      void qc.invalidateQueries({ queryKey: ["alerts"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}
