import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { Priority, SlaHealth, TicketStatus } from "../api/types";
import { PRIORITY_LABELS, SLA_LABELS, STATUS_LABELS } from "../lib/format";

const STATUS_STYLES: Record<TicketStatus, string> = {
  new: "bg-sky-100 text-sky-800",
  open: "bg-indigo-100 text-indigo-800",
  pending: "bg-amber-100 text-amber-800",
  resolved: "bg-emerald-100 text-emerald-800",
  closed: "bg-slate-200 text-slate-700",
};

const PRIORITY_STYLES: Record<Priority, string> = {
  urgent: "bg-red-600 text-white",
  high: "bg-orange-100 text-orange-800",
  normal: "bg-slate-100 text-slate-700",
  low: "bg-slate-50 text-slate-500 ring-1 ring-slate-200",
};

const SLA_STYLES: Record<SlaHealth, string> = {
  on_track: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
  at_risk: "bg-amber-100 text-amber-900",
  breached: "bg-red-100 text-red-800",
  paused: "bg-slate-100 text-slate-500",
};

function Pill({ className, children }: { className: string; children: ReactNode }) {
  return <span className={`inline-block whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium ${className}`}>{children}</span>;
}

export function StatusBadge({ status }: { status: TicketStatus }) {
  return <Pill className={STATUS_STYLES[status]}>{STATUS_LABELS[status]}</Pill>;
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  return <Pill className={PRIORITY_STYLES[priority]}>{PRIORITY_LABELS[priority]}</Pill>;
}

export function SlaBadge({ health }: { health: SlaHealth }) {
  return <Pill className={SLA_STYLES[health]}>{SLA_LABELS[health]}</Pill>;
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" };

export function Button({ variant = "secondary", className = "", type = "button", ...rest }: ButtonProps) {
  const styles = {
    primary: "bg-slate-900 text-white hover:bg-slate-700",
    secondary: "border border-slate-300 bg-white hover:bg-slate-100",
    danger: "border border-red-300 bg-white text-red-700 hover:bg-red-50",
  }[variant];
  return (
    <button
      type={type}
      className={`rounded px-3 py-1.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 ${styles} ${className}`}
      {...rest}
    />
  );
}

export function ErrorBanner({ error }: { error: Error | null | undefined }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
      {error.message}
    </p>
  );
}

export function Card({ title, children, actions }: { title?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      {(title || actions) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          {title && <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

/** Form control look without a width, for inline filters. */
export const fieldClass = "rounded border border-slate-300 bg-white px-3 py-2 text-sm";
export const inputClass = `w-full ${fieldClass}`;
