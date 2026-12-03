import { useState } from "react";
import { useNavigate } from "react-router";
import { useCreateTicket, useTeam } from "../api/tickets";
import { useMe } from "../auth/useAuth";
import { EMPTY_TICKET, Field, TicketForm } from "../components/TicketForm";
import { inputClass } from "../components/ui";

export function NewTicketPage() {
  const { data: me } = useMe();
  const team = useTeam();
  const create = useCreateTicket();
  const navigate = useNavigate();
  const isSupervisor = me?.role === "supervisor";
  // Agents can leave a ticket unassigned or take it themselves; supervisors can pick anyone.
  const [assigneeId, setAssigneeId] = useState<string>(isSupervisor ? "" : String(me?.id ?? ""));

  const agents = (team.data ?? []).filter((u) => u.role === "agent" && (isSupervisor || u.id === me?.id));

  return (
    <div className="max-w-3xl space-y-4">
      <h1 className="text-2xl font-semibold text-slate-900">New ticket</h1>
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-6">
        <TicketForm
          initial={EMPTY_TICKET}
          submitLabel="Create ticket"
          pending={create.isPending}
          error={create.error}
          onSubmit={(fields) =>
            create.mutate(
              { ...fields, assigneeId: assigneeId ? Number(assigneeId) : null },
              { onSuccess: ({ ticket }) => navigate(`/tickets/${ticket.id}`) },
            )
          }
          onCancel={() => navigate(-1)}
        >
          <Field label="Assignee">
            <select value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} className={inputClass}>
              <option value="">Unassigned</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.id === me?.id ? `${a.name} (me)` : a.name}
                </option>
              ))}
            </select>
          </Field>
        </TicketForm>
      </div>
    </div>
  );
}
