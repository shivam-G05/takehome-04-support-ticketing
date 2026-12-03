import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router";
import { api } from "../api/http";
import { useLogin, useMe } from "../auth/useAuth";
import { FullPageMessage } from "../components/RequireAuth";
import { buttonBase, buttonVariants, inputClass } from "../components/ui";

/** Only allow redirects to paths inside this app (no open redirect via ?next=). */
function safeNext(next: string | null): string {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

export function LoginPage() {
  const me = useMe();
  const login = useLogin();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  // The free API host sleeps when idle; ping it as soon as the page opens so it is
  // awake by the time the user submits, and say so if it's slow.
  const health = useQuery({
    queryKey: ["health"],
    queryFn: () => api<{ ok: boolean }>("/health"),
    retry: 6,
    retryDelay: 5000,
  });

  if (me.isPending) return <FullPageMessage text="Loading…" />;
  if (me.data) return <Navigate to={safeNext(params.get("next"))} replace />;

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    login.mutate({ email, password }, { onSuccess: () => navigate(safeNext(params.get("next")), { replace: true }) });
  }

  return (
    <div className="grid min-h-screen place-items-center bg-gradient-to-b from-slate-100 to-slate-50 px-4 py-10">
      <div className="w-full max-w-sm">
      <div className="mb-6 flex flex-col items-center gap-3 text-center">
        <span aria-hidden className="grid h-11 w-11 place-items-center rounded-xl bg-indigo-600 text-white shadow-md shadow-indigo-600/20">
          <svg viewBox="0 0 20 20" fill="currentColor" className="h-5 w-5">
            <path d="M3 5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H9l-4 3v-3a2 2 0 0 1-2-2V5Z" />
          </svg>
        </span>
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Sign in to Helpdesk</h1>
          <p className="mt-1 text-sm text-slate-500">Support ticketing for your team</p>
        </div>
      </div>
      <form onSubmit={onSubmit} className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">

        <label className="block space-y-1">
          <span className="text-sm font-medium text-slate-700">Email</span>
          <input
            type="email"
            required
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={`${inputClass} py-2`}
          />
        </label>

        <label className="block space-y-1">
          <span className="text-sm font-medium text-slate-700">Password</span>
          <input
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={`${inputClass} py-2`}
          />
        </label>

        {login.isError && (
          <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {login.error.message}
          </p>
        )}
        {health.isPending && health.failureCount > 0 && (
          <p role="status" className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            <span aria-hidden className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-amber-300 border-t-amber-700" />
            Waking up the server — this can take up to a minute on the free tier…</p>
        )}

        <button
          type="submit"
          disabled={login.isPending}
          className={`${buttonBase} ${buttonVariants.primary} w-full py-2`}
        >
          {login.isPending ? "Signing in…" : "Sign in"}
        </button>
      </form>
      </div>
    </div>
  );
}
