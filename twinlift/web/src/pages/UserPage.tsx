import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { Page, Post, UserCard } from "../../../shared/types";
import { del, errorMessage, get, post } from "../lib/api";
import { useMe } from "../lib/auth";
import { useAsync } from "../lib/useAsync";
import { AsyncButton, Card, Empty, ErrorBox, Spinner } from "../components/ui";
import { Avatar, PostCard } from "../components/PostCard";

export function UserPage() {
  const { handle = "" } = useParams();
  const me = useMe();
  const card = useAsync(() => get<UserCard>(`/users/${encodeURIComponent(handle)}`), [handle]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadPosts = async (reset: boolean) => {
    try {
      const page = await get<Page<Post>>(`/users/${encodeURIComponent(handle)}/posts${!reset && cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
      setPosts((xs) => (reset ? page.items : [...xs, ...page.items]));
      setCursor(page.nextCursor);
    } catch (e) { setErr(errorMessage(e)); }
  };
  useEffect(() => {
    if (card.data?.canSeePosts) void loadPosts(true);
    else setPosts([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card.data?.canSeePosts, handle]);

  if (card.loading) return <Spinner />;
  if (!card.data) return <ErrorBox error={card.error === "not_found" ? "No such user." : card.error} />;
  const u = card.data;

  const follow = async () => {
    setErr(null);
    try { card.setData(await post<UserCard>(`/users/${encodeURIComponent(u.handle)}/follow`)); } catch (e) { setErr(errorMessage(e)); }
  };
  const unfollow = async () => {
    setErr(null);
    try { card.setData(await del<UserCard>(`/users/${encodeURIComponent(u.handle)}/follow`)); } catch (e) { setErr(errorMessage(e)); }
  };

  return (
    <div style={{ maxWidth: 640, margin: "0 auto" }}>
      <Card>
        <div className="user-head">
          <Avatar user={u} size="lg" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1 style={{ margin: 0 }}>{u.displayName}</h1>
            <div className="muted">@{u.handle}</div>
            <div className="counts"><span><strong className="num">{u.followers}</strong> followers</span><span><strong className="num">{u.following}</strong> following</span></div>
          </div>
          {u.isMe ? <Link className="btn small" to="/profile">Edit profile</Link>
            : u.myFollow === "accepted" ? <AsyncButton className="btn small" onClick={unfollow}>Following ✓</AsyncButton>
            : u.myFollow === "pending" ? <AsyncButton className="btn small" onClick={unfollow}>Requested (cancel)</AsyncButton>
            : <AsyncButton className="btn small primary" onClick={follow}>Follow</AsyncButton>}
        </div>
        {u.bio && <p style={{ whiteSpace: "pre-wrap" }}>{u.bio}</p>}
        <ErrorBox error={err} />
      </Card>
      {!u.canSeePosts ? (
        <Empty>This account is private. Follow to request access to their posts.</Empty>
      ) : (
        <>
          {posts.map((p) => <PostCard key={p.id} post={p} units={me.profile.units} meId={me.id} onDeleted={() => setPosts((xs) => xs.filter((x) => x.id !== p.id))} />)}
          {posts.length === 0 && <Empty>No posts yet.</Empty>}
          {cursor && <button className="btn block" onClick={() => loadPosts(false)}>Load more</button>}
        </>
      )}
    </div>
  );
}
