/** Feed (you + people you follow) and Explore (public posts), with cursor paging. */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { Page, Post, PublicUser } from "../../../shared/types";
import { errorMessage, get } from "../lib/api";
import { useMe } from "../lib/auth";
import { Empty, ErrorBox, Spinner, Tabs, TextInput } from "../components/ui";
import { Avatar, PostCard } from "../components/PostCard";
import { useNavigate } from "react-router-dom";

export function Feed({ mode }: { mode: "feed" | "explore" }) {
  const me = useMe();
  const nav = useNavigate();
  const [items, setItems] = useState<Post[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = async (reset = false) => {
    setLoading(true);
    setErr(null);
    try {
      const c = reset ? null : cursor;
      const page = await get<Page<Post>>(`/${mode}${c ? `?cursor=${encodeURIComponent(c)}` : ""}`);
      setItems((xs) => (reset ? page.items : [...xs, ...page.items]));
      setCursor(page.nextCursor);
      setDone(!page.nextCursor);
    } catch (e) { setErr(errorMessage(e)); } finally { setLoading(false); }
  };
  useEffect(() => {
    setItems([]); setCursor(null); setDone(false);
    void load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  return (
    <div style={{ maxWidth: 640, margin: "0 auto" }}>
      <div className="row between">
        <h1>{mode === "feed" ? "Feed" : "Explore"}</h1>
        <div className="row">
          <Link className="btn small" to="/follow-requests">Requests</Link>
          <Link className="btn small primary" to="/post/new">+ Share</Link>
        </div>
      </div>
      <Tabs label="Feed type" tabs={[{ id: "feed", label: "Following" }, { id: "explore", label: "Explore" }]} value={mode} onChange={(m) => nav(m === "feed" ? "/feed" : "/explore")} />
      <UserSearch />
      <ErrorBox error={err} />
      {items.map((p) => <PostCard key={p.id} post={p} units={me.profile.units} meId={me.id} onDeleted={() => setItems((xs) => xs.filter((x) => x.id !== p.id))} />)}
      {loading && <Spinner />}
      {!loading && items.length === 0 && <Empty>{mode === "feed" ? "Nothing here yet. Share your progress or follow people from Explore." : "No public posts yet."}</Empty>}
      {!done && !loading && items.length > 0 && <button className="btn block" onClick={() => load()}>Load more</button>}
    </div>
  );
}

function UserSearch() {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<PublicUser[]>([]);
  useEffect(() => {
    if (q.trim().length < 2) { setRes([]); return; }
    // Debounce: wait until typing pauses before asking the server.
    const t = setTimeout(() => get<PublicUser[]>(`/users/search?q=${encodeURIComponent(q.trim())}`).then(setRes, () => setRes([])), 300);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div>
      <TextInput label="Find lifters" type="search" value={q} maxLength={40} placeholder="name or @handle" onChange={(e) => setQ(e.target.value)} />
      {res.length > 0 && (
        <ul className="list card" style={{ padding: "0 1rem" }}>
          {res.map((u) => (
            <li key={u.id}><Link to={`/u/${u.handle}`} className="row" style={{ textDecoration: "none", color: "inherit" }}><Avatar user={u} /> <span><strong>{u.displayName}</strong> <span className="muted">@{u.handle}</span></span></Link></li>
          ))}
        </ul>
      )}
    </div>
  );
}
