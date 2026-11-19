import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, money, timeAgo } from "../api/client";
import type { Post } from "../api/types";
import { useAuth } from "../auth";
import { UserChip, VisibilityTag } from "./ui";

/** Shown instead of the image when the viewer may not see the post. */
export function LockedMedia({ post }: { post: Post }) {
  const price = post.author.subscriptionPriceCents;
  return (
    <div className="relative grid aspect-square w-full place-items-center overflow-hidden bg-gradient-to-br from-neutral-200 via-neutral-300 to-neutral-400">
      <div className="absolute inset-0 backdrop-blur-xl" />
      <div className="relative grid max-w-xs gap-3 px-6 text-center">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-white/80 text-xl" aria-hidden>🔒</span>
        <p className="font-display text-lg font-semibold">
          {post.visibility === "subscribers" ? `Subscribe to ${post.author.username}` : `Follow ${post.author.username}`}
        </p>
        <p className="text-sm text-neutral-700">
          {post.visibility === "subscribers"
            ? `This post is for subscribers${price ? `, ${money(price)}/month` : ""}.`
            : "This post is for followers only."}
        </p>
        <Link to={`/u/${post.author.username}`} className="btn-primary mx-auto">
          {post.visibility === "subscribers" ? "See subscription" : "Go to profile"}
        </Link>
      </div>
    </div>
  );
}

export function LikeButton({ post }: { post: Post }) {
  const { me } = useAuth();
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: () => api(`/posts/${post.id}/like`, { method: post.likedByMe ? "DELETE" : "POST" }),
    onSuccess: () => qc.invalidateQueries(),
  });
  return (
    <button
      className="flex items-center gap-1.5 text-sm font-semibold disabled:opacity-40"
      disabled={!me || post.locked || m.isPending}
      onClick={() => m.mutate()}
      aria-pressed={post.likedByMe}
    >
      <span className={post.likedByMe ? "text-rose-500" : ""} aria-hidden>{post.likedByMe ? "♥" : "♡"}</span>
      {post.likeCount} {post.likeCount === 1 ? "like" : "likes"}
    </button>
  );
}

export function PostCard({ post }: { post: Post }) {
  return (
    <article className="card overflow-hidden">
      <header className="flex items-center justify-between gap-2 px-4 py-3">
        <UserChip user={post.author} sub={timeAgo(post.createdAt)} />
        <VisibilityTag v={post.visibility} />
      </header>
      {post.locked ? (
        <LockedMedia post={post} />
      ) : (
        <Link to={`/p/${post.id}`}>
          <img src={post.imageUrl!} alt={post.caption ?? ""} className="aspect-square w-full bg-neutral-100 object-cover" loading="lazy" />
        </Link>
      )}
      <div className="grid gap-2 px-4 py-3">
        <div className="flex items-center gap-4">
          <LikeButton post={post} />
          <Link to={`/p/${post.id}`} className="text-sm text-neutral-500 hover:text-ink">
            {post.commentCount} {post.commentCount === 1 ? "comment" : "comments"}
          </Link>
        </div>
        {post.caption && (
          <p className="text-sm">
            <Link to={`/u/${post.author.username}`} className="mr-1.5 font-semibold">{post.author.username}</Link>
            {post.caption}
          </p>
        )}
      </div>
    </article>
  );
}

export function PostTile({ post }: { post: Post }) {
  return (
    <Link to={`/p/${post.id}`} className="group relative block aspect-square overflow-hidden bg-neutral-200">
      {post.locked ? (
        <div className="grid h-full place-items-center bg-gradient-to-br from-neutral-200 to-neutral-400 text-center">
          <span className="text-sm font-semibold text-neutral-700">🔒 {post.visibility === "subscribers" ? "Subscribers" : "Followers"}</span>
        </div>
      ) : (
        <img src={post.imageUrl!} alt={post.caption ?? ""} className="h-full w-full object-cover transition group-hover:scale-105" loading="lazy" />
      )}
    </Link>
  );
}
