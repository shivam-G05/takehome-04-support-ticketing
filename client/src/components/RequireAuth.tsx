import { Navigate, Outlet, useLocation } from "react-router";
import { useMe } from "../auth/useAuth";

/** Route guard. This only decides what to *show*; the API enforces every permission itself. */
export function RequireAuth() {
  const me = useMe();
  const location = useLocation();

  if (me.isPending) return <FullPageMessage text="Loading…" />;
  if (me.isError) return <FullPageMessage text={`Can't reach the server: ${me.error.message}`} />;
  if (!me.data) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  return <Outlet />;
}

export function FullPageMessage({ text }: { text: string }) {
  return (
    <div className="grid min-h-screen place-items-center px-4 text-sm text-slate-500" role="status">
      <div className="flex items-center gap-3">
        {text.endsWith("…") && <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-slate-200 border-t-indigo-600" />}
        {text}
      </div>
    </div>
  );
}
