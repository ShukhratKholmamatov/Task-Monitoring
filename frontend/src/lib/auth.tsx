import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { setLanguage } from "@/i18n";
import { api, ApiError } from "./api";
import type { Me, User } from "./types";

interface AuthCtx {
  me: Me;
  isDirector: boolean;
}

const Ctx = createContext<AuthCtx | null>(null);

export function useMeQuery() {
  return useQuery({
    queryKey: ["me"],
    queryFn: () => api.get<Me>("auth/me/"),
    retry: (count, err) => !(err instanceof ApiError && [401, 403].includes(err.status)) && count < 2,
    staleTime: 5 * 60_000,
  });
}

export function useAuth(): AuthCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside RequireAuth");
  return v;
}

/** Gate for the application shell. Server session is the source of truth. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const q = useMeQuery();
  const qc = useQueryClient();
  const loc = useLocation();

  useEffect(() => {
    const onUnauthorized = () => qc.setQueryData(["me"], null);
    window.addEventListener("tracking:unauthorized", onUnauthorized);
    return () => window.removeEventListener("tracking:unauthorized", onUnauthorized);
  }, [qc]);

  useEffect(() => {
    if (q.data?.language) setLanguage(q.data.language);
  }, [q.data?.language]);

  if (q.isLoading) {
    return (
      <div className="grid h-screen place-items-center text-muted">
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-line border-t-accent" />
      </div>
    );
  }
  if (!q.data) {
    const next = loc.pathname + loc.search;
    return <Navigate to={`/login${next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}`} replace />;
  }
  return <Ctx.Provider value={{ me: q.data, isDirector: q.data.role === "director" }}>{children}</Ctx.Provider>;
}

/** Active users for pickers (director first, then alphabetical). */
export function useUsers(includeInactive = false) {
  return useQuery({
    queryKey: ["users", includeInactive],
    queryFn: () => api.get<User[]>("users/", { include_inactive: includeInactive ? 1 : undefined }),
    staleTime: 5 * 60_000,
    select: (list) =>
      [...list].sort((a, b) =>
        a.role !== b.role ? (a.role === "director" ? -1 : 1) : a.full_name.localeCompare(b.full_name),
      ),
  });
}
