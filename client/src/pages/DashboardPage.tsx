import { useMe } from "../auth/useAuth";

// Placeholder until the dashboard is built (session 5).
export function DashboardPage() {
  const { data: user } = useMe();
  return (
    <div className="space-y-2">
      <h1 className="text-2xl font-semibold">Dashboard</h1>
      <p className="text-slate-600">
        Signed in as <strong>{user?.name}</strong> ({user?.role}).
      </p>
    </div>
  );
}
