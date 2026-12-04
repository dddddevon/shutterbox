// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import { useAuth } from "../auth";

/** Shows whether the lab's planted flaws are on. */
export function LabBadge({ compact = false }: { compact?: boolean }) {
  const q = useQuery({ queryKey: ["health"], queryFn: () => api<{ lab: string }>("/health"), staleTime: 30_000 });
  if (!q.data) return null;
  const vuln = q.data.lab === "vuln";
  return (
    <span
      title={vuln ? "Security lab: the planted IDOR flaws are switched on" : "Security lab: all access checks are on"}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-bold ${vuln ? "bg-blush-100 text-[#b14a3a]" : "bg-mint-100 text-mint-700"}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${vuln ? "bg-blush-500" : "bg-mint-600"}`} aria-hidden />
      {compact ? (vuln ? "vuln" : "secure") : `Lab · ${vuln ? "vulnerable" : "secure"}`}
    </span>
  );
}

/** Pick which lab user you act as. Handy for seeing an attack from the victim's side. */
export default function ViewingAs({ compact = false }: { compact?: boolean }) {
  const { me, users, switchTo } = useAuth();
  const nav = useNavigate();
  return (
    <div className={compact ? "flex items-center gap-2" : "grid gap-1"}>
      <label htmlFor={compact ? "viewing-as-mobile" : "viewing-as"} className={compact ? "sr-only" : "label"}>Viewing as</label>
      <select
        id={compact ? "viewing-as-mobile" : "viewing-as"}
        className="rounded-full border-0 bg-white px-3 py-2 text-sm font-medium shadow-sm ring-1 ring-brand-100 focus:outline-none focus:ring-4 focus:ring-brand-200"
        value={me?.username ?? ""}
        onChange={async (e) => {
          await switchTo(e.target.value);
          nav("/");
        }}
      >
        {!me && <option value="">Pick a lab user</option>}
        {users.map((u) => (
          <option key={u.id} value={u.username}>
            {u.username}
            {u.username === "eve" ? " (attacker)" : u.role !== "user" ? ` (${u.role})` : ""}
          </option>
        ))}
      </select>
    </div>
  );
}
