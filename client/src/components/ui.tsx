import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { Priority, SlaHealth, TicketStatus } from "../api/types";
import { PRIORITY_LABELS, SLA_LABELS, STATUS_LABELS } from "../lib/format";

const STATUS_STYLES: Record<TicketStatus, string> = {
  new: "bg-sky-50 text-sky-700 ring-sky-600/20",
  open: "bg-indigo-50 text-indigo-700 ring-indigo-600/20",
  pending: "bg-amber-50 text-amber-800 ring-amber-600/25",
  resolved: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  closed: "bg-slate-100 text-slate-600 ring-slate-500/20",
};

const STATUS_DOTS: Record<TicketStatus, string> = {
  new: "bg-sky-500",
  open: "bg-indigo-500",
  pending: "bg-amber-500",
  resolved: "bg-emerald-500",
  closed: "bg-slate-400",
};

const PRIORITY_STYLES: Record<Priority, string> = {
  urgent: "bg-red-600 text-white ring-red-700",
  high: "bg-orange-50 text-orange-700 ring-orange-600/25",
  normal: "bg-white text-slate-700 ring-slate-300",
  low: "bg-white text-slate-500 ring-slate-200",
};

const PRIORITY_DOTS: Record<Priority, string> = {
  urgent: "bg-white",
  high: "bg-orange-500",
  normal: "bg-slate-400",
  low: "bg-slate-300",
};

const SLA_STYLES: Record<SlaHealth, string> = {
  on_track: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  at_risk: "bg-amber-100 text-amber-900 ring-amber-500/50 font-semibold",
  breached: "bg-red-600 text-white ring-red-700 font-semibold",
  paused: "bg-slate-100 text-slate-500 ring-slate-400/20",
};

const SLA_DOTS: Record<SlaHealth, string> = {
  on_track: "bg-emerald-500",
  at_risk: "bg-amber-500",
  breached: "bg-white",
  paused: "bg-slate-400",
};

function Pill({ className, dot, children }: { className: string; dot?: string; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium leading-5 ring-1 ring-inset ${className}`}
    >
      {dot && <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />}
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: TicketStatus }) {
  return (
    <Pill className={STATUS_STYLES[status]} dot={STATUS_DOTS[status]}>
      {STATUS_LABELS[status]}
    </Pill>
  );
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  return (
    <Pill className={PRIORITY_STYLES[priority]} dot={PRIORITY_DOTS[priority]}>
      {PRIORITY_LABELS[priority]}
    </Pill>
  );
}

export function SlaBadge({ health }: { health: SlaHealth }) {
  return (
    <Pill className={SLA_STYLES[health]} dot={SLA_DOTS[health]}>
      {SLA_LABELS[health]}
    </Pill>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" };

export const buttonBase =
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50";
export const buttonVariants = {
  primary: "bg-indigo-600 text-white shadow-sm hover:bg-indigo-700 active:bg-indigo-800",
  secondary: "border border-slate-300 bg-white text-slate-700 shadow-xs hover:border-slate-400 hover:bg-slate-50 active:bg-slate-100",
  danger: "border border-red-300 bg-white text-red-700 shadow-xs hover:bg-red-50 active:bg-red-100",
};

export function Button({ variant = "secondary", className = "", type = "button", ...rest }: ButtonProps) {
  return <button type={type} className={`${buttonBase} ${buttonVariants[variant]} ${className}`} {...rest} />;
}

export function ErrorBanner({ error }: { error: Error | null | undefined }) {
  if (!error) return null;
  return (
    <p role="alert" className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
      <span aria-hidden className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-red-600 text-[10px] font-bold text-white">
        !
      </span>
      <span>{error.message}</span>
    </p>
  );
}

export function Card({ title, children, actions }: { title?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      {(title || actions) && (
        <div className="mb-4 flex items-center justify-between gap-2">
          {title && <h2 className="text-sm font-semibold text-slate-900">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

/** Form control look without a width, for inline filters. */
export const fieldClass =
  "rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 shadow-xs hover:border-slate-400 disabled:bg-slate-50 disabled:text-slate-500";
export const inputClass = `w-full ${fieldClass}`;

/** Shared table chrome: wrap a <table className="data-table ..."> in this. */
export const tableWrapClass = "overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs";
export const tableHeadClass = "border-b border-slate-200 text-left uppercase";

/** Row-level SLA emphasis (left rail) for at-risk / breached tickets. */
export function slaRowClass(health: SlaHealth): string {
  return health === "breached" ? "row-breached" : health === "at_risk" ? "row-at-risk" : "";
}

/** Centered message for empty / loading table bodies and panels. */
export function EmptyState({ title, hint, loading }: { title: string; hint?: ReactNode; loading?: boolean }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center" role={loading ? "status" : undefined}>
      {loading ? (
        <span aria-hidden className="h-5 w-5 animate-spin rounded-full border-2 border-slate-200 border-t-indigo-600" />
      ) : (
        <span aria-hidden className="grid h-10 w-10 place-items-center rounded-full bg-slate-100 text-slate-400">
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-5 w-5">
            <path d="M3 7.5 5 3.5h10l2 4M3 7.5V16h14V7.5M3 7.5h4.5l1 2h3l1-2H17" strokeLinejoin="round" />
          </svg>
        </span>
      )}
      <p className="text-sm font-medium text-slate-700">{title}</p>
      {hint && <p className="max-w-sm text-sm text-slate-500">{hint}</p>}
    </div>
  );
}

/** Skeleton placeholder for a whole page while its first load is in flight. */
export function PageLoading({ label }: { label: string }) {
  return (
    <div className="space-y-4" role="status" aria-label={label}>
      <div className="skeleton h-7 w-48" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skeleton h-24" />
        ))}
      </div>
      <div className="skeleton h-64" />
      <span className="sr-only">{label}</span>
    </div>
  );
}
