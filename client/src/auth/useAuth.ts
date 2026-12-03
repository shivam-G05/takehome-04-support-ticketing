import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, shouldRetry } from "../api/http";
import type { User } from "../api/types";

export const ME_KEY = ["me"] as const;

/** The signed-in user, or null when signed out. */
export function useMe() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: async (): Promise<User | null> => {
      try {
        return (await api<{ user: User }>("/auth/me")).user;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: Infinity,
    retry: shouldRetry,
  });
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { email: string; password: string }) =>
      api<{ user: User }>("/auth/login", { method: "POST", body: input }),
    onSuccess: ({ user }) => qc.setQueryData(ME_KEY, user),
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>("/auth/logout", { method: "POST" }),
    onSettled: async () => {
      // Order matters. Marking the user signed out FIRST notifies the route guard, which is still
      // subscribed to this query, so it redirects to the login page. qc.clear() would detach that
      // subscription and the screen would never update.
      qc.setQueryData(ME_KEY, null);
      // Then drop every other cached response, so the next person to sign in never sees this user's data.
      await qc.cancelQueries({ predicate: (q) => q.queryKey[0] !== ME_KEY[0] });
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== ME_KEY[0] });
    },
  });
}
