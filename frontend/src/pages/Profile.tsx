// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, money } from "../api/client";
import type { Profile } from "../api/types";
import { useAuth } from "../auth";
import { PostTile } from "../components/PostCard";
import { Avatar, Empty, ErrorNote, Spinner } from "../components/ui";

export default function ProfilePage() {
  const { username = "" } = useParams();
  const { me } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["profile", username], queryFn: () => api<Profile>(`/users/${username}`) });

  const follow = useMutation({
    mutationFn: (p: Profile) => api(`/follows/${p.id}`, { method: p.followedByMe ? "DELETE" : "POST" }),
    onSuccess: () => qc.invalidateQueries(),
  });
  const subscribe = useMutation({
    mutationFn: (p: Profile) => api<{ checkoutUrl: string }>("/subscriptions", { method: "POST", json: { creatorId: p.id } }),
    // Hand off to the payment provider's hosted checkout page.
    onSuccess: (r) => nav(new URL(r.checkoutUrl, window.location.origin).pathname),
  });
  const message = useMutation({
    mutationFn: (p: Profile) => api<{ id: number }>("/conversations", { method: "POST", json: { username: p.username } }),
    onSuccess: (r) => nav(`/messages/${r.id}`),
  });

  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorNote error={q.error ?? "Not found"} />;
  const p = q.data;

  return (
    <div className="mx-auto grid max-w-4xl gap-6">
      <section className="card overflow-hidden">
        <div className="h-32 bg-gradient-to-r from-brand-200 via-[#e9d8ff] to-blush-200 sm:h-40" aria-hidden />
        <div className="flex flex-col gap-5 px-6 pb-6 sm:flex-row sm:items-end sm:px-8">
        <div className="-mt-14 sm:-mt-16"><span className="inline-block rounded-full bg-white p-1.5 shadow-soft"><Avatar user={p} size={112} /></span></div>
        <div className="grid min-w-0 flex-1 gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-3xl font-extrabold tracking-tight">{p.username}</h1>
            {p.isMe ? (
              <Link to="/settings" className="btn-ghost">Edit profile</Link>
            ) : (
              <>
                <button className={p.followedByMe ? "btn-ghost" : "btn-primary"} disabled={follow.isPending} onClick={() => follow.mutate(p)}>
                  {p.followedByMe ? "Following" : "Follow"}
                </button>
                <button className="btn-ghost" onClick={() => message.mutate(p)}>Message</button>
              </>
            )}
          </div>
          <div className="flex flex-wrap gap-2 text-sm">
            <span className="rounded-full bg-brand-50 px-3 py-1 text-brand-700"><b>{p._count.posts}</b> posts</span>
            <span className="rounded-full bg-brand-50 px-3 py-1 text-brand-700"><b>{p._count.followers}</b> followers</span>
            <span className="rounded-full bg-brand-50 px-3 py-1 text-brand-700"><b>{p._count.following}</b> following</span>
          </div>
          <div className="text-sm">
            <p className="font-semibold">{p.displayName}</p>
            <p className="whitespace-pre-line text-neutral-700">{p.bio}</p>
            {p.isPrivate && <p className="mt-2 inline-block rounded-full bg-neutral-100 px-3 py-1 text-xs text-neutral-600">🔒 Private account: posts are for followers.</p>}
          </div>
        </div>
        </div>
      </section>

      {p.subscriptionPriceCents && !p.isMe && (
        <section className="card flex flex-wrap items-center justify-between gap-4 bg-gradient-to-r from-blush-50 via-white to-brand-50 p-5 sm:px-8">
          <div>
            <p className="font-display text-lg font-bold">✨ Subscribe to {p.username}</p>
            <p className="text-sm text-neutral-600">{money(p.subscriptionPriceCents)}/month · unlocks every subscriber post · cancel anytime</p>
          </div>
          {p.subscribedByMe ? (
            <span className="rounded-full bg-mint-100 px-4 py-1.5 text-sm font-semibold text-mint-700">Subscribed ✓</span>
          ) : (
            <button className="btn-primary" disabled={subscribe.isPending} onClick={() => subscribe.mutate(p)}>
              Subscribe for {money(p.subscriptionPriceCents)}
            </button>
          )}
        </section>
      )}
      <ErrorNote error={follow.error ?? subscribe.error ?? message.error} />

      {p.posts.length === 0 ? (
        <Empty title="No posts yet" />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
          {p.posts.map((post) => <PostTile key={post.id} post={post} />)}
        </div>
      )}
    </div>
  );
}
