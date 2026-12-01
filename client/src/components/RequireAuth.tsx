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
  return <div className="grid min-h-screen place-items-center text-slate-500">{text}</div>;
}
