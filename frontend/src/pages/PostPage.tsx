// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
import { useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, timeAgo } from "../api/client";
import type { Comment, Post } from "../api/types";
import { useAuth } from "../auth";
import { LikeButton, LockedMedia } from "../components/PostCard";
import { ErrorNote, Spinner, UserChip, VisibilityTag } from "../components/ui";

export default function PostPage() {
  const { id } = useParams();
  const { me } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [body, setBody] = useState("");

  // A locked post comes back as 403 with the post's metadata, so we can still render the lock screen.
  const q = useQuery({
    queryKey: ["post", id],
    queryFn: async () => {
      try {
        return await api<Post>(`/posts/${id}`);
      } catch (e) {
        if (e instanceof ApiError && e.status === 403 && e.body?.post) return e.body.post as Post;
        throw e;
      }
    },
  });
  const post = q.data;
  const comments = useQuery({
    queryKey: ["comments", id],
    queryFn: () => api<Comment[]>(`/posts/${id}/comments`),
    enabled: Boolean(post && !post.locked),
  });
  const addComment = useMutation({
    mutationFn: () => api(`/posts/${id}/comments`, { method: "POST", json: { body } }),
    onSuccess: () => {
      setBody("");
      qc.invalidateQueries();
    },
  });
  const del = useMutation({
    mutationFn: () => api(`/posts/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries();
      nav(`/u/${post?.author.username}`);
    },
  });
  const report = useMutation({
    mutationFn: () => api(`/posts/${id}/report`, { method: "POST", json: { reason: "Reported from post page" } }),
  });
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (q.isLoading) return <Spinner />;
  if (!post) return <ErrorNote error={q.error ?? "Post not found"} />;
  const canDelete = me && (me.id === post.author.id || me.role === "admin");

  return (
    <div className="card mx-auto grid max-w-5xl gap-3 overflow-hidden p-3 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="overflow-hidden rounded-3xl bg-brand-50">
        {post.locked ? <LockedMedia post={post} /> : <img src={post.imageUrl!} alt={post.caption ?? ""} className="aspect-square w-full object-cover" />}
      </div>
      <div className="flex min-w-0 flex-col">
        <header className="flex items-center justify-between gap-2 border-b border-brand-50 px-3 pb-3 pt-2">
          <UserChip user={post.author} sub={timeAgo(post.createdAt)} />
          <VisibilityTag v={post.visibility} />
        </header>
        <div className="grid flex-1 content-start gap-3 overflow-y-auto px-3 py-4 text-[15px] leading-relaxed">
          {post.caption && (
            <p><b className="mr-1.5">{post.author.username}</b>{post.caption}</p>
          )}
          {comments.data?.map((c) => (
            <p key={c.id}>
              <b className="mr-1.5">{c.author.username}</b>{c.body}
              <span className="ml-2 text-xs text-neutral-400">{timeAgo(c.createdAt)}</span>
            </p>
          ))}
          {post.locked && <p className="text-neutral-500">Comments are hidden until you can see the post.</p>}
        </div>
        <div className="grid gap-3 border-t border-brand-50 px-1 pb-1 pt-3">
          <div className="flex flex-wrap items-center gap-4">
            <LikeButton post={post} />
            {me && !post.locked && me.id !== post.author.id && (
              <button className="rounded-full px-3 py-1.5 text-sm font-medium text-neutral-500 hover:bg-neutral-100 hover:text-ink" disabled={report.isSuccess} onClick={() => report.mutate()}>
                {report.isSuccess ? "Reported" : "Report"}
              </button>
            )}
            {canDelete && !confirmDelete && (
              <button className="rounded-full px-3 py-1.5 text-sm font-medium text-blush-500 hover:bg-blush-50" onClick={() => setConfirmDelete(true)}>Delete</button>
            )}
            {confirmDelete && (
              <span className="flex items-center gap-2 text-sm">
                Delete this post?
                <button className="font-semibold text-blush-500" onClick={() => del.mutate()}>Delete</button>
                <button className="text-neutral-500" onClick={() => setConfirmDelete(false)}>Cancel</button>
              </span>
            )}
          </div>
          {me && !post.locked && (
            <form
              className="flex gap-2"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                if (body.trim()) addComment.mutate();
              }}
            >
              <label htmlFor="comment-body" className="sr-only">Add a comment</label>
              <input id="comment-body" className="input" placeholder="Add a comment…" value={body} onChange={(e) => setBody(e.target.value)} />
              <button className="btn-primary" disabled={!body.trim() || addComment.isPending}>Post</button>
            </form>
          )}
          <ErrorNote error={addComment.error ?? del.error ?? report.error} />
        </div>
      </div>
    </div>
  );
}
