/** The Helpdesk mark: a speech bubble with a check, for a ticket that got its reply. Same artwork as public/favicon.svg. */
export function Logo({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={`shrink-0 drop-shadow-sm ${className}`}>
      <rect width="64" height="64" rx="14" fill="#4f46e5" />
      <path d="M16 20a5 5 0 0 1 5-5h22a5 5 0 0 1 5 5v14a5 5 0 0 1-5 5H31l-9 8v-8h-1a5 5 0 0 1-5-5V20Z" fill="#ffffff" />
      <path d="M25 27.5l5 5 9-10" fill="none" stroke="#4f46e5" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
