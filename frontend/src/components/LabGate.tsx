import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import { ErrorNote, Spinner } from "./ui";

// When the server has LAB_GATE_PASSWORD set, nothing loads until the lab password is entered.
// This keeps a deliberately vulnerable app away from strangers when it is deployed online.
export default function LabGate({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["gate"], queryFn: () => api<{ enabled: boolean; unlocked: boolean }>("/gate"), staleTime: Infinity });
  const [password, setPassword] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const relock = () => qc.invalidateQueries({ queryKey: ["gate"] });
    window.addEventListener("sb:gate", relock);
    return () => window.removeEventListener("sb:gate", relock);
  }, [qc]);

  if (q.isLoading) return <Spinner />;
  if (q.error) {
    return (
      <div className="mx-auto max-w-md p-8">
        <ErrorNote error={q.error} />
        <p className="mt-3 text-sm text-neutral-600">The app can't reach its API at <code>/api</code>. If this is a fresh deployment, check that the API and database are set up (see docs/deployment.md).</p>
      </div>
    );
  }
  if (!q.data || q.data.unlocked) return <>{children}</>;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/gate", { method: "POST", json: { password } });
      await qc.invalidateQueries();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen place-items-center px-4">
      <form onSubmit={submit} className="card grid w-full max-w-sm gap-4 p-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-orange-700">Security lab</p>
          <h1 className="mt-1 font-display text-2xl font-bold">Shutterbox</h1>
          <p className="mt-1 text-sm text-neutral-600">This app is deliberately vulnerable, so it's password-protected. Enter the lab password to continue.</p>
        </div>
        <div>
          <label className="label" htmlFor="gate-password">Lab password</label>
          <input id="gate-password" type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus required />
        </div>
        <ErrorNote error={error} />
        <button className="btn-primary" disabled={busy}>{busy ? "Checking…" : "Enter lab"}</button>
      </form>
    </div>
  );
}
