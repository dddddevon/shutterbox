import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import type { Post, UserLite } from "../api/types";
import { PostTile } from "../components/PostCard";
import { ErrorNote, Spinner, UserChip } from "../components/ui";

export default function Explore() {
  const [q, setQ] = useState("");
  const posts = useQuery({ queryKey: ["explore"], queryFn: () => api<Post[]>("/explore") });
  const people = useQuery({
    queryKey: ["search", q],
    queryFn: () => api<UserLite[]>(`/users/search?q=${encodeURIComponent(q)}`),
    enabled: q.trim().length > 0,
  });
  return (
    <div className="mx-auto grid max-w-4xl gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-2xl font-bold">Explore</h1>
        <div className="w-full max-w-xs">
          <label htmlFor="explore-search" className="sr-only">Search people</label>
          <input id="explore-search" className="input" placeholder="Search people" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      {q.trim() && (
        <div className="card grid gap-3 p-4">
          {people.data?.length === 0 && <p className="text-sm text-neutral-500">Nobody matches “{q}”.</p>}
          {people.data?.map((u) => <UserChip key={u.id} user={u} sub={u.displayName} />)}
        </div>
      )}
      {posts.isLoading && <Spinner />}
      <ErrorNote error={posts.error} />
      <div className="grid grid-cols-3 gap-1">
        {posts.data?.map((p) => <PostTile key={p.id} post={p} />)}
      </div>
    </div>
  );
}
