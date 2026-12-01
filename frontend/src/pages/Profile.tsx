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
  const needLogin = () => nav("/login", { state: { from: `/u/${p.username}` } });

  return (
    <div className="mx-auto grid max-w-4xl gap-8">
      <section className="flex flex-col gap-6 sm:flex-row sm:items-center">
        <Avatar user={p} size={112} />
        <div className="grid min-w-0 flex-1 gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-2xl font-bold">{p.username}</h1>
            {p.isMe ? (
              <Link to="/settings" className="btn-ghost">Edit profile</Link>
            ) : (
              <>
                <button className={p.followedByMe ? "btn-ghost" : "btn-primary"} disabled={follow.isPending} onClick={() => (me ? follow.mutate(p) : needLogin())}>
                  {p.followedByMe ? "Following" : "Follow"}
                </button>
                <button className="btn-ghost" onClick={() => (me ? message.mutate(p) : needLogin())}>Message</button>
              </>
            )}
          </div>
          <div className="flex gap-6 text-sm">
            <span><b>{p._count.posts}</b> posts</span>
            <span><b>{p._count.followers}</b> followers</span>
            <span><b>{p._count.following}</b> following</span>
          </div>
          <div className="text-sm">
            <p className="font-semibold">{p.displayName}</p>
            <p className="whitespace-pre-line text-neutral-700">{p.bio}</p>
            {p.isPrivate && <p className="mt-1 text-xs text-neutral-500">🔒 Private account: posts are for followers.</p>}
          </div>
        </div>
      </section>

      {p.subscriptionPriceCents && !p.isMe && (
        <section className="card flex flex-wrap items-center justify-between gap-4 border-amber-200 bg-amber-50 p-4">
          <div>
            <p className="font-display font-semibold">Subscribe to {p.username}</p>
            <p className="text-sm text-neutral-600">{money(p.subscriptionPriceCents)}/month · unlocks every subscriber post · cancel anytime</p>
          </div>
          {p.subscribedByMe ? (
            <span className="rounded-full bg-emerald-100 px-3 py-1 text-sm font-semibold text-emerald-800">Subscribed</span>
          ) : (
            <button className="btn-primary" disabled={subscribe.isPending} onClick={() => (me ? subscribe.mutate(p) : needLogin())}>
              Subscribe for {money(p.subscriptionPriceCents)}
            </button>
          )}
        </section>
      )}
      <ErrorNote error={follow.error ?? subscribe.error ?? message.error} />

      {p.posts.length === 0 ? (
        <Empty title="No posts yet" />
      ) : (
        <div className="grid grid-cols-3 gap-1">
          {p.posts.map((post) => <PostTile key={post.id} post={post} />)}
        </div>
      )}
    </div>
  );
}
