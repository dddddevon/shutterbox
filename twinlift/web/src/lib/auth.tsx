/**
 * Session context: asks the server "who am I?" once and shares the answer.
 * The server is the source of truth; this is only a cache for rendering.
 */
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { Me, SessionState } from "../../../shared/types";
import { api } from "./api";

interface AuthCtx {
  session: SessionState | null; // null while loading
  me: Me | null;
  refresh: () => Promise<SessionState>;
  setSession: (s: SessionState) => void;
}

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionState | null>(null);
  const refresh = useCallback(async () => {
    try {
      const s = await api<SessionState>("/auth/session", { allow401: true });
      setSession(s);
      return s;
    } catch {
      const s: SessionState = { state: "anonymous" };
      setSession(s);
      return s;
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const me = session?.state === "authenticated" ? session.me : null;
  return <Ctx.Provider value={{ session, me, refresh, setSession }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth outside AuthProvider");
  return c;
}

/** For pages that only render when signed in. */
export function useMe(): Me {
  const { me } = useAuth();
  if (!me) throw new Error("useMe without a signed-in user");
  return me;
}
