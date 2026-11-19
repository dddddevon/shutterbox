import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import type { Post } from "../api/types";
import { PostCard } from "../components/PostCard";
import { Empty, ErrorNote, Spinner } from "../components/ui";

export default function Feed() {
  const q = useQuery({ queryKey: ["feed"], queryFn: () => api<Post[]>("/feed") });
  return (
    <div className="mx-auto grid max-w-xl gap-6">
      <div>
        <h1 className="font-display text-2xl font-bold">Home</h1>
        <p className="text-sm text-neutral-500">Newest first, only from people you follow. No ads, no suggested posts.</p>
      </div>
      {q.isLoading && <Spinner />}
      <ErrorNote error={q.error} />
      {q.data?.length === 0 && (
        <Empty title="Your feed is empty">
          Follow a few people on <Link to="/explore" className="font-semibold text-brand-600">Explore</Link> and their posts show up here.
        </Empty>
      )}
      {q.data?.map((p) => <PostCard key={p.id} post={p} />)}
    </div>
  );
}
