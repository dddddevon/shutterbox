// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
import { createContext, useContext, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "./api/client";
import type { Me, Role } from "./api/types";

// No sign-up, log-in or passwords: you always act as one of the seeded lab users.
// The server picks "eve" by default; switchTo() changes who you are.
export interface LabUser {
  id: number;
  username: string;
  displayName: string;
  role: Role;
}

interface AuthState {
  me: Me | null;
  loading: boolean;
  error: unknown;
  users: LabUser[];
  switchTo: (username: string) => Promise<void>;
}

const Ctx = createContext<AuthState>(null!);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        return await api<Me>("/auth/me");
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 60_000,
  });
  const users = useQuery({ queryKey: ["lab-users"], queryFn: () => api<LabUser[]>("/auth/users"), staleTime: 60_000 });
  const value: AuthState = {
    me: q.data ?? null,
    loading: q.isLoading,
    error: q.error,
    users: users.data ?? [],
    switchTo: async (username) => {
      await api("/auth/switch", { method: "POST", json: { username } });
      // Everything on screen belonged to the previous user: clear it and fetch again.
      await qc.resetQueries();
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
