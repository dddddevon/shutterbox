// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, money, timeAgo } from "../api/client";
import type { Post } from "../api/types";
import { useAuth } from "../auth";
import { UserChip, VisibilityTag } from "./ui";
import { ChatIcon, HeartIcon, LockIcon } from "./icons";

/** Shown instead of the image when the viewer may not see the post. */
export function LockedMedia({ post, rounded = true }: { post: Post; rounded?: boolean }) {
  const price = post.author.subscriptionPriceCents;
  const subs = post.visibility === "subscribers";
  return (
    <div className={`relative grid aspect-square w-full place-items-center overflow-hidden bg-gradient-to-br from-brand-100 via-[#f1e6ff] to-blush-100 ${rounded ? "rounded-3xl" : ""}`}>
      <div className="absolute -left-10 top-6 h-48 w-48 rounded-full bg-brand-300/50 blur-3xl" aria-hidden />
      <div className="absolute -right-6 bottom-4 h-56 w-56 rounded-full bg-blush-200/70 blur-3xl" aria-hidden />
      <div className="relative mx-6 grid max-w-xs gap-3 rounded-3xl bg-white/70 px-6 py-7 text-center shadow-soft ring-1 ring-white backdrop-blur-md">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-brand-400 to-[#b083f5] text-white shadow-glow">
          <LockIcon size={22} />
        </span>
        <p className="font-display text-lg font-bold">{subs ? `Subscribe to ${post.author.username}` : `Follow ${post.author.username}`}</p>
        <p className="text-sm text-neutral-600">
          {subs ? `This post is for subscribers${price ? `, ${money(price)}/month` : ""}.` : "This post is for followers only."}
        </p>
        <Link to={`/u/${post.author.username}`} className="btn-primary mx-auto">
          {subs ? "See subscription" : "Go to profile"}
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
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold transition disabled:opacity-40 ${
        post.likedByMe ? "bg-blush-50 text-blush-500" : "text-neutral-600 hover:bg-blush-50 hover:text-blush-500"
      }`}
      disabled={!me || post.locked || m.isPending}
      onClick={() => m.mutate()}
      aria-pressed={post.likedByMe}
    >
      <HeartIcon size={19} filled={post.likedByMe} />
      {post.likeCount} {post.likeCount === 1 ? "like" : "likes"}
    </button>
  );
}

export function PostCard({ post }: { post: Post }) {
  return (
    <article className="card overflow-hidden p-3">
      <header className="flex items-center justify-between gap-2 px-2 pb-3 pt-1">
        <UserChip user={post.author} sub={timeAgo(post.createdAt)} />
        <VisibilityTag v={post.visibility} />
      </header>
      {post.locked ? (
        <LockedMedia post={post} />
      ) : (
        <Link to={`/p/${post.id}`} className="block overflow-hidden rounded-3xl">
          <img src={post.imageUrl!} alt={post.caption ?? ""} className="aspect-square w-full bg-brand-50 object-cover transition duration-500 hover:scale-[1.02]" loading="lazy" />
        </Link>
      )}
      <div className="grid gap-2 px-1 pb-1 pt-2">
        <div className="flex items-center gap-1">
          <LikeButton post={post} />
          <Link to={`/p/${post.id}`} className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-neutral-600 transition hover:bg-brand-50 hover:text-brand-600">
            <ChatIcon size={18} />
            {post.commentCount} {post.commentCount === 1 ? "comment" : "comments"}
          </Link>
        </div>
        {post.caption && (
          <p className="px-2 text-[15px] leading-relaxed">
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
    <Link to={`/p/${post.id}`} className="group relative block aspect-square overflow-hidden rounded-2xl bg-brand-50 shadow-soft ring-1 ring-white sm:rounded-3xl">
      {post.locked ? (
        <div className="grid h-full place-items-center bg-gradient-to-br from-brand-100 via-[#f1e6ff] to-blush-100 text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/80 px-3 py-1.5 text-xs font-semibold text-brand-700 shadow-sm backdrop-blur">
            <LockIcon size={14} /> {post.visibility === "subscribers" ? "Subscribers" : "Followers"}
          </span>
        </div>
      ) : (
        <img src={post.imageUrl!} alt={post.caption ?? ""} className="h-full w-full object-cover transition duration-500 group-hover:scale-105" loading="lazy" />
      )}
    </Link>
  );
}
