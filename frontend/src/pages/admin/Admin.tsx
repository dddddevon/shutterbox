// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
import { useState } from "react";
import { NavLink, Route, Routes } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, money, timeAgo } from "../../api/client";
import type { Role, Subscription, UserLite } from "../../api/types";
import { ErrorNote, Spinner, UserChip } from "../../components/ui";

/* ---------- shared ---------- */

function useAdmin<T>(key: string, path: string) {
  return useQuery({ queryKey: ["admin", key], queryFn: () => api<T>(`/admin${path}`) });
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="card p-5">
      <p className="text-xs font-semibold text-neutral-500">{label}</p>
      <p className="mt-1 font-display text-3xl font-extrabold tabular-nums tracking-tight">{value}</p>
    </div>
  );
}

/* ---------- overview ---------- */

function Overview() {
  const q = useAdmin<{ users: number; creators: number; posts: number; activeSubs: number; revenueCents: number; openReports: number }>("stats", "/stats");
  if (q.isLoading) return <Spinner />;
  if (!q.data) return <ErrorNote error={q.error} />;
  const s = q.data;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      <Stat label="Users" value={s.users} />
      <Stat label="Creators" value={s.creators} />
      <Stat label="Posts" value={s.posts} />
      <Stat label="Active subscriptions" value={s.activeSubs} />
      <Stat label="Revenue (test)" value={money(s.revenueCents)} />
      <Stat label="Open reports" value={s.openReports} />
    </div>
  );
}

/* ---------- users ---------- */

interface AdminUser {
  id: number;
  username: string;
  email: string;
  role: Role;
  bannedAt: string | null;
  createdAt: string;
  _count: { posts: number; followers: number; subscribers: number };
}

function Users() {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const list = useQuery({ queryKey: ["admin", "users", q], queryFn: () => api<AdminUser[]>(`/admin/users?q=${encodeURIComponent(q)}`) });
  // IDOR-6 target: this endpoint should be admin-only.
  const patch = useMutation({
    mutationFn: ({ id, body }: { id: number; body: { role?: Role; banned?: boolean } }) => api(`/admin/users/${id}`, { method: "PATCH", json: body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin"] }),
  });
  return (
    <div className="grid gap-4">
      <div className="max-w-xs">
        <label htmlFor="admin-user-search" className="sr-only">Search users</label>
        <input id="admin-user-search" className="input" placeholder="Search username or email" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <ErrorNote error={list.error ?? patch.error} />
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-brand-50/60 text-left text-xs font-semibold text-neutral-500">
            <tr><th className="px-3 py-2">ID</th><th>User</th><th>Email</th><th>Posts</th><th>Subscribers</th><th>Role</th><th className="pr-3">Status</th></tr>
          </thead>
          <tbody>
            {list.data?.map((u) => (
              <tr key={u.id} className="border-t border-brand-50">
                <td className="px-3 py-2 tabular-nums text-neutral-500">{u.id}</td>
                <td className="font-semibold">{u.username}</td>
                <td className="text-neutral-600">{u.email}</td>
                <td className="tabular-nums">{u._count.posts}</td>
                <td className="tabular-nums">{u._count.subscribers}</td>
                <td>
                  <label className="sr-only" htmlFor={`role-${u.id}`}>Role for {u.username}</label>
                  <select id={`role-${u.id}`} className="rounded-full border-0 bg-[#f5f3fa] px-3 py-1 text-sm ring-1 ring-brand-100" value={u.role} onChange={(e) => patch.mutate({ id: u.id, body: { role: e.target.value as Role } })}>
                    <option value="user">user</option>
                    <option value="creator">creator</option>
                    <option value="admin">admin</option>
                  </select>
                </td>
                <td className="pr-3">
                  <button
                    className={`rounded-full px-2.5 py-1 text-xs font-semibold ${u.bannedAt ? "bg-blush-100 text-[#b14a3a]" : "bg-mint-100 text-mint-700"}`}
                    onClick={() => patch.mutate({ id: u.id, body: { banned: !u.bannedAt } })}
                    title={u.bannedAt ? "Click to unban" : "Click to ban"}
                  >
                    {u.bannedAt ? "Banned" : "Active"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------- content ---------- */

interface ReportRow {
  id: number;
  reason: string;
  createdAt: string;
  reporter: UserLite;
  post: { id: number; caption: string; imageUrl: string; author: UserLite };
}

function Content() {
  const qc = useQueryClient();
  const list = useAdmin<ReportRow[]>("reports", "/reports");
  const done = () => qc.invalidateQueries({ queryKey: ["admin"] });
  const dismiss = useMutation({ mutationFn: (id: number) => api(`/admin/reports/${id}/dismiss`, { method: "POST" }), onSuccess: done });
  const remove = useMutation({ mutationFn: (postId: number) => api(`/admin/posts/${postId}`, { method: "DELETE" }), onSuccess: done });
  if (list.isLoading) return <Spinner />;
  return (
    <div className="grid gap-3">
      <ErrorNote error={list.error ?? dismiss.error ?? remove.error} />
      {list.data?.length === 0 && <p className="text-sm text-neutral-500">No open reports.</p>}
      {list.data?.map((r) => (
        <div key={r.id} className="card flex flex-wrap items-center gap-4 p-3">
          <img src={r.post.imageUrl} alt="" className="h-20 w-20 rounded-2xl object-cover" />
          <div className="min-w-0 flex-1 text-sm">
            <p><b>{r.post.author.username}</b>: {r.post.caption}</p>
            <p className="text-neutral-500">Reported by {r.reporter.username} {timeAgo(r.createdAt)} ago · “{r.reason}”</p>
          </div>
          <div className="flex gap-2">
            <button className="btn-ghost" onClick={() => dismiss.mutate(r.id)}>Dismiss</button>
            <button className="btn-danger" onClick={() => remove.mutate(r.post.id)}>Remove post</button>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------- subscriptions ---------- */

function Subs() {
  const qc = useQueryClient();
  const list = useAdmin<(Subscription & { subscriber: UserLite; _count: { invoices: number } })[]>("subs", "/subscriptions");
  const cancel = useMutation({
    mutationFn: (id: number) => api(`/admin/subscriptions/${id}/cancel`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin"] }),
  });
  return (
    <div className="card overflow-x-auto">
      <ErrorNote error={list.error ?? cancel.error} />
      <table className="w-full text-sm">
        <thead className="bg-brand-50/60 text-left text-xs font-semibold text-neutral-500">
          <tr><th className="px-3 py-2">ID</th><th>Subscriber</th><th>Creator</th><th>Price</th><th>Status</th><th>Invoices</th><th className="pr-3" /></tr>
        </thead>
        <tbody>
          {list.data?.map((s) => (
            <tr key={s.id} className="border-t border-brand-50">
              <td className="px-3 py-2 tabular-nums text-neutral-500">{s.id}</td>
              <td><UserChip user={s.subscriber} /></td>
              <td><UserChip user={s.creator} /></td>
              <td className="tabular-nums">{money(s.priceCents)}</td>
              <td>{s.status}</td>
              <td className="tabular-nums">{s._count.invoices}</td>
              <td className="pr-3">{s.status === "active" && <button className="text-sm font-semibold text-blush-500" onClick={() => cancel.mutate(s.id)}>Cancel</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------- audit ---------- */

function Audit() {
  const list = useAdmin<{ id: number; action: string; target: string; createdAt: string; admin: UserLite }[]>("audit", "/audit");
  return (
    <div className="card divide-y divide-brand-50">
      <ErrorNote error={list.error} />
      {list.data?.length === 0 && <p className="p-4 text-sm text-neutral-500">No admin actions yet.</p>}
      {list.data?.map((a) => (
        <p key={a.id} className="flex flex-wrap gap-x-3 px-4 py-2 text-sm">
          <span className="font-mono text-xs text-neutral-400">{new Date(a.createdAt).toLocaleString()}</span>
          {/* If eve shows up here, IDOR-6 was used: she isn't an admin. */}
          <b>{a.admin.username}</b> <span>{a.action}</span> <span className="font-mono text-neutral-500">{a.target}</span>
        </p>
      ))}
    </div>
  );
}

/* ---------- lab controls ---------- */

function Lab() {
  const qc = useQueryClient();
  const q = useAdmin<{ mode: string; flaws: { id: string; description: string; enabled: boolean }[] }>("lab", "/lab");
  const [confirm, setConfirm] = useState(false);
  const reset = useMutation({
    mutationFn: () => api("/admin/lab/reset", { method: "POST" }),
    onSuccess: () => {
      setConfirm(false);
      qc.invalidateQueries();
    },
  });
  if (!q.data) return <ErrorNote error={q.error} />;
  return (
    <div className="grid gap-4">
      <p className="text-sm">
        Mode: <b className={q.data.mode === "vuln" ? "text-blush-500" : "text-mint-700"}>{q.data.mode}</b>. Change it with <code className="rounded-md bg-brand-50 px-1.5">LAB_MODE=vuln|secure</code> in <code className="rounded-md bg-brand-50 px-1.5">.env</code> and restart the API.
      </p>
      <div className="card divide-y divide-brand-50">
        {q.data.flaws.map((f) => (
          <div key={f.id} className="flex items-start gap-3 px-4 py-3 text-sm">
            <span className={`mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${f.enabled ? "bg-blush-100 text-[#b14a3a]" : "bg-mint-100 text-mint-700"}`}>
              {f.enabled ? "OPEN" : "CLOSED"}
            </span>
            <span><b>{f.id}</b> · {f.description}</span>
          </div>
        ))}
      </div>
      <div className="card flex flex-wrap items-center gap-3 p-4">
        <div className="flex-1 text-sm">
          <p className="font-semibold">Reset lab data</p>
          <p className="text-neutral-500">Deletes everything and restores the seed users, posts, DMs and invoices. You'll be logged out.</p>
        </div>
        {!confirm ? (
          <button className="btn-danger" onClick={() => setConfirm(true)}>Reset…</button>
        ) : (
          <div className="flex gap-2">
            <button className="btn-danger" disabled={reset.isPending} onClick={() => reset.mutate()}>{reset.isPending ? "Resetting…" : "Yes, reset"}</button>
            <button className="btn-ghost" onClick={() => setConfirm(false)}>Cancel</button>
          </div>
        )}
      </div>
      <ErrorNote error={reset.error} />
    </div>
  );
}

/* ---------- shell ---------- */

const tabs = [
  ["", "Overview"],
  ["users", "Users"],
  ["content", "Reports"],
  ["subscriptions", "Subscriptions"],
  ["audit", "Audit log"],
  ["lab", "Lab controls"],
] as const;

export default function Admin() {
  // Ask the API, not the client, whether we're an admin.
  const gate = useAdmin("stats", "/stats");
  if (gate.isLoading) return <Spinner />;
  if (gate.error instanceof ApiError && gate.error.status === 403) {
    return (
      <div className="card mx-auto max-w-md p-8 text-center">
        <p className="font-display text-lg font-semibold">Admins only</p>
        <p className="mt-2 text-sm text-neutral-500">The server refused this page for your account.</p>
      </div>
    );
  }
  return (
    <div className="mx-auto grid max-w-5xl gap-6">
      <div><h1 className="page-title">Admin panel</h1><p className="page-sub">Moderation, subscriptions and lab controls.</p></div>
      <nav className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-full bg-white p-1.5 shadow-soft">
        {tabs.map(([to, label]) => (
          <NavLink
            key={to}
            to={to ? `/admin/${to}` : "/admin"}
            end
            className={({ isActive }) => `whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold transition ${isActive ? "bg-gradient-to-r from-brand-500 to-[#a86ff0] text-white shadow-glow" : "text-neutral-500 hover:bg-brand-50 hover:text-ink"}`}
          >
            {label}
          </NavLink>
        ))}
      </nav>
      <Routes>
        <Route index element={<Overview />} />
        <Route path="users" element={<Users />} />
        <Route path="content" element={<Content />} />
        <Route path="subscriptions" element={<Subs />} />
        <Route path="audit" element={<Audit />} />
        <Route path="lab" element={<Lab />} />
      </Routes>
    </div>
  );
}
