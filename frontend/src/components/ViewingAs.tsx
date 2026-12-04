import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth";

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
