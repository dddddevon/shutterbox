import { Link } from "react-router-dom";
import type { UserLite } from "../api/types";

const PALETTE = ["#4f5dff", "#e2557a", "#14a38b", "#f08c2e", "#8b5cf6", "#0ea5e9"];

export function Avatar({ user, size = 36 }: { user: Pick<UserLite, "username" | "displayName">; size?: number }) {
  const color = PALETTE[user.username.charCodeAt(0) % PALETTE.length];
  const letter = (user.displayName || user.username).charAt(0).toUpperCase();
  return (
    <span
      className="inline-grid shrink-0 place-items-center rounded-full font-display font-bold text-white"
      style={{ width: size, height: size, background: color, fontSize: size * 0.42 }}
      aria-hidden
    >
      {letter}
    </span>
  );
}

export function UserChip({ user, sub }: { user: UserLite; sub?: string }) {
  return (
    <Link to={`/u/${user.username}`} className="flex min-w-0 items-center gap-2 hover:opacity-80">
      <Avatar user={user} size={32} />
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold">
          {user.username}
          {user.role === "creator" && <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">CREATOR</span>}
          {user.role === "admin" && <span className="ml-1 rounded bg-neutral-900 px-1.5 py-0.5 text-[10px] font-semibold text-white">ADMIN</span>}
        </span>
        {sub && <span className="block truncate text-xs text-neutral-500">{sub}</span>}
      </span>
    </Link>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  const msg = error instanceof Error ? error.message : String(error);
  return <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{msg}</p>;
}

export function Spinner() {
  return <p className="py-10 text-center text-sm text-neutral-500">Loading…</p>;
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="card px-6 py-12 text-center">
      <p className="font-display text-lg font-semibold">{title}</p>
      {children && <div className="mt-2 text-sm text-neutral-500">{children}</div>}
    </div>
  );
}

export function VisibilityTag({ v }: { v: string }) {
  if (v === "public") return null;
  const label = v === "subscribers" ? "Subscribers" : "Followers";
  const cls = v === "subscribers" ? "bg-amber-100 text-amber-800" : "bg-sky-100 text-sky-800";
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${cls}`}>{label}</span>;
}
