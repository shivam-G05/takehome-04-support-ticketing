import { useState, type FormEvent, type ReactNode } from "react";
import { CATEGORIES, PRIORITIES, type TicketFields } from "../api/types";
import { CATEGORY_LABELS, PRIORITY_LABELS } from "../lib/format";
import { Button, ErrorBanner, inputClass } from "./ui";

export const EMPTY_TICKET: TicketFields = {
  subject: "",
  description: "",
  requesterName: "",
  requesterEmail: "",
  priority: "normal",
  category: "other",
};

type Props = {
  initial: TicketFields;
  submitLabel: string;
  pending: boolean;
  error: Error | null;
  onSubmit: (fields: TicketFields) => void;
  onCancel?: () => void;
  /** Extra fields, e.g. the assignee picker on the create page. */
  children?: ReactNode;
};

/** Create and edit share one form. The server validates again; this is only for convenience. */
export function TicketForm({ initial, submitLabel, pending, error, onSubmit, onCancel, children }: Props) {
  const [fields, setFields] = useState(initial);
  const set = <K extends keyof TicketFields>(key: K, value: TicketFields[K]) => setFields((f) => ({ ...f, [key]: value }));

  function submit(e: FormEvent) {
    e.preventDefault();
    onSubmit(fields);
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Subject">
        <input required maxLength={200} value={fields.subject} onChange={(e) => set("subject", e.target.value)} className={inputClass} />
      </Field>
      <Field label="Description">
        <textarea
          required
          rows={6}
          value={fields.description}
          onChange={(e) => set("description", e.target.value)}
          className={inputClass}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Requester name">
          <input required value={fields.requesterName} onChange={(e) => set("requesterName", e.target.value)} className={inputClass} />
        </Field>
        <Field label="Requester email">
          <input
            required
            type="email"
            value={fields.requesterEmail}
            onChange={(e) => set("requesterEmail", e.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label="Priority">
          <select value={fields.priority} onChange={(e) => set("priority", e.target.value as TicketFields["priority"])} className={inputClass}>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABELS[p]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Category">
          <select value={fields.category} onChange={(e) => set("category", e.target.value as TicketFields["category"])} className={inputClass}>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </Field>
        {children}
      </div>
      <ErrorBanner error={error} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </Button>
        {onCancel && (
          <Button onClick={onCancel} disabled={pending}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      {children}
    </label>
  );
}
