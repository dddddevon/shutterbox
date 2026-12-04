// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, money } from "../api/client";
import type { Invoice, Subscription } from "../api/types";
import { useAuth } from "../auth";
import { ErrorNote, UserChip } from "../components/ui";
import ViewingAs, { LabBadge } from "../components/ViewingAs";

function ProfileForm() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const [form, setForm] = useState({ displayName: "", bio: "", email: "", isPrivate: false, price: "" });
  useEffect(() => {
    if (me)
      setForm({
        displayName: me.displayName,
        bio: me.bio,
        email: me.email,
        isPrivate: me.isPrivate,
        price: me.subscriptionPriceCents ? (me.subscriptionPriceCents / 100).toFixed(2) : "",
      });
  }, [me]);
  const save = useMutation({
    // IDOR-2 target: the user id is in the URL. Try changing it in your proxy.
    mutationFn: () =>
      api(`/users/${me!.id}`, {
        method: "PATCH",
        json: {
          displayName: form.displayName,
          bio: form.bio,
          email: form.email,
          isPrivate: form.isPrivate,
          ...(me!.role !== "admin" ? { subscriptionPriceCents: form.price ? Math.round(Number(form.price) * 100) : null } : {}),
        },
      }),
    onSuccess: () => qc.invalidateQueries(),
  });

  return (
    <form
      className="card grid gap-5 p-6 sm:p-8"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <h2 className="font-display text-xl font-bold">Profile</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="set-name">Display name</label>
          <input id="set-name" className="input" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="set-email">Email</label>
          <input id="set-email" type="email" className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="set-bio">Bio</label>
        <textarea id="set-bio" className="input min-h-20" value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} maxLength={300} />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={form.isPrivate} onChange={(e) => setForm({ ...form, isPrivate: e.target.checked })} />
        Private account (only followers see your posts)
      </label>
      {me?.role !== "admin" && (
        <div>
          <label className="label" htmlFor="set-price">Monthly subscription price (USD)</label>
          <input id="set-price" type="number" min="1" max="100" step="0.01" placeholder="Leave empty to turn subscriptions off" className="input max-w-xs" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
          <p className="mt-1 text-xs text-neutral-500">Setting a price makes you a creator, so you can post for paying subscribers.</p>
        </div>
      )}
      <ErrorNote error={save.error} />
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={save.isPending}>Save</button>
        {save.isSuccess && <span className="rounded-full bg-mint-100 px-3 py-1 text-sm font-semibold text-mint-700">Saved ✓</span>}
      </div>
    </form>
  );
}

function Billing() {
  const qc = useQueryClient();
  const subs = useQuery({ queryKey: ["my-subs"], queryFn: () => api<Subscription[]>("/subscriptions") });
  const invoices = useQuery({ queryKey: ["my-invoices"], queryFn: () => api<Invoice[]>("/invoices") });
  const cancel = useMutation({
    mutationFn: (id: number) => api(`/subscriptions/${id}/cancel`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries(),
  });
  return (
    <section className="card grid gap-5 p-6 sm:p-8">
      <h2 className="font-display text-xl font-bold">Subscriptions and receipts</h2>
      <div className="grid gap-3">
        {subs.data?.length === 0 && <p className="text-sm text-neutral-500">You don't subscribe to anyone yet.</p>}
        {subs.data?.map((s) => (
          <div key={s.id} className="flex flex-wrap items-center justify-between gap-3">
            <UserChip user={s.creator} sub={`${money(s.priceCents)}/month · ${s.status}${s.currentPeriodEnd && s.status === "active" ? ` · renews ${new Date(s.currentPeriodEnd).toLocaleDateString()}` : ""}`} />
            {s.status === "active" && (
              <button className="btn-ghost" disabled={cancel.isPending} onClick={() => cancel.mutate(s.id)}>Cancel</button>
            )}
          </div>
        ))}
      </div>
      <ErrorNote error={cancel.error} />
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs font-semibold text-neutral-500">
              <th className="py-2">Receipt</th><th>Creator</th><th>Amount</th><th>Paid</th>
            </tr>
          </thead>
          <tbody>
            {invoices.data?.map((i) => (
              <tr key={i.id} className="border-t border-brand-50">
                {/* IDOR-5 target: receipts are addressed by a sequential id. */}
                <td className="py-2"><Link className="font-semibold text-brand-600" to={`/invoices/${i.id}`}>#{i.id}</Link></td>
                <td>{i.subscription.creator.username}</td>
                <td className="tabular-nums">{money(i.amountCents)}</td>
                <td>{new Date(i.paidAt).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {invoices.data?.length === 0 && <p className="py-2 text-sm text-neutral-500">No receipts yet.</p>}
      </div>
    </section>
  );
}

/** The lab controls that used to sit in the sidebar: which seeded user you act as, and the lab mode. */
function LabSection() {
  return (
    <section className="card grid gap-4 bg-gradient-to-br from-white via-white to-brand-50 p-6 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-xl font-bold">Lab</h2>
        <LabBadge />
      </div>
      <p className="text-sm text-neutral-500">There are no logins in this lab. Pick a seeded user to see the app as them: eve is the attacker, admin opens the admin panel.</p>
      <div className="max-w-xs"><ViewingAs /></div>
    </section>
  );
}

export default function Settings() {
  return (
    <div className="mx-auto grid max-w-2xl gap-6">
      <div><h1 className="page-title">Settings</h1><p className="page-sub">Switch lab user, and edit your profile, privacy and subscriptions.</p></div>
      <LabSection />
      <ProfileForm />
      <Billing />
    </div>
  );
}
