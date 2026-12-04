// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
// The mock payment provider's hosted checkout page. It is styled apart from the app on purpose:
// in a real deployment this page belongs to the provider (for example Stripe Checkout), not to us.
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, money } from "../api/client";
import type { UserLite } from "../api/types";
import { ErrorNote, Spinner } from "../components/ui";

interface Session {
  sessionId: string;
  status: string;
  priceCents: number;
  creator: UserLite;
}

export default function Checkout() {
  const { sessionId = "" } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["checkout", sessionId], queryFn: () => api<Session>(`/billing/checkout/${sessionId}`) });
  const [card, setCard] = useState("4242 4242 4242 4242");
  const [billingName, setName] = useState("");
  const [billingAddress, setAddress] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  async function pay(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ creatorUsername: string }>(`/billing/checkout/${sessionId}/pay`, {
        method: "POST",
        json: { cardNumber: card, billingName, billingAddress },
      });
      await qc.invalidateQueries();
      nav(`/u/${r.creatorUsername}`);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen px-4 py-10">
      <div className="mx-auto grid max-w-3xl overflow-hidden rounded-4xl bg-white shadow-lift md:grid-cols-2">
        <div className="grid content-start gap-4 bg-gradient-to-br from-[#2b2350] to-[#4a3a8c] p-8 text-white">
          <p className="text-xs font-bold uppercase tracking-widest text-slate-400">MockPay · test mode</p>
          {q.isLoading && <p className="text-slate-300">Loading…</p>}
          {q.data && (
            <>
              <p className="text-slate-300">Subscribe to {q.data.creator.displayName || q.data.creator.username} on Shutterbox</p>
              <p className="font-display text-4xl font-bold">{money(q.data.priceCents)}<span className="text-base font-normal text-slate-400"> / month</span></p>
              <p className="text-sm text-slate-400">Renews monthly. Cancel anytime in Shutterbox settings.</p>
            </>
          )}
          <Link to="/" className="mt-6 text-sm text-slate-400 hover:text-white">← Back to Shutterbox</Link>
        </div>
        <form onSubmit={pay} className="grid content-start gap-4 p-8">
          {q.isLoading && <Spinner />}
          <ErrorNote error={q.error} />
          {q.data?.status === "pending" && (
            <>
              <div>
                <label className="label" htmlFor="co-card">Card number</label>
                <input id="co-card" className="input font-mono" value={card} onChange={(e) => setCard(e.target.value)} inputMode="numeric" required />
                <p className="mt-1 text-xs text-slate-500">Test cards: 4242 4242 4242 4242 succeeds, 4000 0000 0000 0002 is declined.</p>
              </div>
              <div>
                <label className="label" htmlFor="co-name">Name on card</label>
                <input id="co-name" className="input" value={billingName} onChange={(e) => setName(e.target.value)} required />
              </div>
              <div>
                <label className="label" htmlFor="co-address">Billing address</label>
                <input id="co-address" className="input" value={billingAddress} onChange={(e) => setAddress(e.target.value)} required />
              </div>
              <ErrorNote error={error} />
              <button className="btn bg-[#2b2350] text-white shadow-lift hover:bg-[#3a2f6b]" disabled={busy}>{busy ? "Paying…" : `Pay ${money(q.data.priceCents)}`}</button>
              <p className="text-xs text-slate-500">Lab only. Never enter a real card.</p>
            </>
          )}
          {q.data && q.data.status !== "pending" && <p className="text-sm">This checkout is already {q.data.status}.</p>}
        </form>
      </div>
    </div>
  );
}
