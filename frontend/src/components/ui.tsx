// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
import { Link } from "react-router-dom";
import type { UserLite } from "../api/types";

// Soft two-tone gradients, picked by the first letter of the username so each person keeps theirs.
const PALETTE: [string, string][] = [
  ["#a08aff", "#7c66f5"],
  ["#ffb7a8", "#f28b7a"],
  ["#8ee0c0", "#3fb98a"],
  ["#ffd89a", "#f5a94a"],
  ["#c9a7ff", "#a46bf0"],
  ["#9fd3ff", "#4fa3e8"],
];

export function Avatar({ user, size = 36 }: { user: Pick<UserLite, "username" | "displayName">; size?: number }) {
  const [a, b] = PALETTE[user.username.charCodeAt(0) % PALETTE.length];
  const letter = (user.displayName || user.username).charAt(0).toUpperCase();
  return (
    <span
      className="inline-grid shrink-0 place-items-center rounded-full font-display font-bold text-white ring-2 ring-white"
      style={{ width: size, height: size, background: `linear-gradient(135deg, ${a}, ${b})`, fontSize: size * 0.42 }}
      aria-hidden
    >
      {letter}
    </span>
  );
}

export function RoleBadge({ role }: { role: string }) {
  if (role === "creator") return <span className="pill ml-1.5 bg-blush-100 text-[#c25a49]">Creator</span>;
  if (role === "admin") return <span className="pill ml-1.5 bg-ink text-white">Admin</span>;
  return null;
}

export function UserChip({ user, sub }: { user: UserLite; sub?: string }) {
  return (
    <Link to={`/u/${user.username}`} className="flex min-w-0 items-center gap-2.5 rounded-full transition hover:opacity-80">
      <Avatar user={user} size={36} />
      <span className="min-w-0">
        <span className="flex items-center truncate text-sm font-semibold">
          {user.username}
          <RoleBadge role={user.role} />
        </span>
        {sub && <span className="block truncate text-xs text-neutral-500">{sub}</span>}
      </span>
    </Link>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  const msg = error instanceof Error ? error.message : String(error);
  return <p className="rounded-2xl bg-blush-50 px-4 py-2.5 text-sm text-[#b14a3a] ring-1 ring-blush-100">{msg}</p>;
}

export function Spinner() {
  return (
    <div className="grid place-items-center py-14" role="status" aria-label="Loading">
      <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-brand-100 border-t-brand-500" />
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="card px-6 py-14 text-center">
      <span className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-brand-100 to-blush-100 text-2xl" aria-hidden>✿</span>
      <p className="font-display text-lg font-bold">{title}</p>
      {children && <div className="mx-auto mt-2 max-w-sm text-sm text-neutral-500">{children}</div>}
    </div>
  );
}

export function VisibilityTag({ v }: { v: string }) {
  if (v === "public") return null;
  const label = v === "subscribers" ? "Subscribers" : "Followers";
  const cls = v === "subscribers" ? "bg-blush-100 text-[#c25a49]" : "bg-brand-100 text-brand-700";
  return <span className={`pill ${cls}`}>{label}</span>;
}
