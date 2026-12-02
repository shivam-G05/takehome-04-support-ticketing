import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./http";
import type { QueueItem } from "./queue";
import type { TicketStatus } from "./types";

export type AlertItem = QueueItem & { canAcknowledge: boolean };

export function useAlerts() {
  return useQuery({
    queryKey: ["alerts", "list"],
    queryFn: async () => (await api<{ items: AlertItem[] }>("/alerts")).items,
    refetchInterval: 60_000,
  });
}

/** The nav badge. Polls once a minute: clocks move even when nobody clicks anything. */
export function useAlertCount(enabled: boolean) {
  return useQuery({
    queryKey: ["alerts", "count"],
    queryFn: async () => (await api<{ count: number }>("/alerts/count")).count,
    refetchInterval: 60_000,
    enabled,
  });
}

export function useAcknowledgeAlert() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ticketId: number) => api(`/tickets/${ticketId}/acknowledge-alert`, { method: "POST" }),
    onSuccess: (_data, ticketId) => {
      void qc.invalidateQueries({ queryKey: ["alerts"] });
      void qc.invalidateQueries({ queryKey: ["tickets", "detail", ticketId] });
      void qc.invalidateQueries({ queryKey: ["tickets", "timeline", ticketId] });
    },
  });
}

export type AgentLoad = { id: number; name: string; active: number; pending: number; resolved: number; breaching: number };

export type Dashboard = {
  generatedAt: string;
  headline: { open: number; pending: number; resolvedThisWeek: number; breaching: number; atRisk: number };
  byStatus: { status: TicketStatus; count: number }[];
  byAgent: AgentLoad[];
  unassigned: { active: number; pending: number; breaching: number };
  resolvedPerWeek: { week: string; count: number }[];
};

export function useDashboard() {
  return useQuery({
    queryKey: ["dashboard"],
    queryFn: () => api<Dashboard>("/dashboard"),
    refetchInterval: 60_000,
  });
}
