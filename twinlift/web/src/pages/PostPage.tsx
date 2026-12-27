import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type { Comment, Post } from "../../../shared/types";
import { del, errorMessage, get, post } from "../lib/api";
import { useMe } from "../lib/auth";
import { timeAgo } from "../lib/format";
import { useAsync } from "../lib/useAsync";
import { Card, ErrorBox, Spinner, TextArea } from "../components/ui";
import { PostCard } from "../components/PostCard";

export function PostPage() {
  const { id = "" } = useParams();
  const me = useMe();
  const nav = useNavigate();
  const p = useAsync(() => get<Post>(`/posts/${encodeURIComponent(id)}`), [id]);
  const comments = useAsync(() => get<Comment[]>(`/posts/${encodeURIComponent(id)}/comments`), [id]);
  const [body, setBody] = useState("");
  const [err, setErr] = useState<string | null>(null);

  if (p.loading) return <Spinner />;
  if (p.error || !p.data) return <ErrorBox error={p.error === "not_found" ? "This post doesn't exist or you can't see it." : p.error} />;

  return (
    <div style={{ maxWidth: 640, margin: "0 auto" }}>
      <PostCard post={p.data} units={me.profile.units} meId={me.id} linkToPost={false} onDeleted={() => nav("/feed")} />
      <Card title="Comments">
        {comments.data?.map((c) => (
          <div className="comment" key={c.id}>
            <div className="row between">
              <span><Link to={`/u/${c.author.handle}`}><strong>{c.author.displayName}</strong></Link> <span className="small muted">{timeAgo(c.createdAt)}</span></span>
              {(c.author.id === me.id || p.data!.author.id === me.id) && (
                <button className="btn small ghost" onClick={async () => { try { await del(`/comments/${c.id}`); void comments.reload(); } catch (e) { setErr(errorMessage(e)); } }}>Delete</button>
              )}
            </div>
            <p>{c.body}</p>
          </div>
        ))}
        {comments.data?.length === 0 && <p className="muted">No comments yet.</p>}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!body.trim()) return;
            setErr(null);
            try { await post(`/posts/${p.data!.id}/comments`, { body: body.trim() }); setBody(""); void comments.reload(); }
            catch (ex) { setErr(errorMessage(ex)); }
          }}
          style={{ marginTop: "0.75rem" }}
        >
          <TextArea label="Add a comment" value={body} maxLength={1000} onChange={(e) => setBody(e.target.value)} />
          <ErrorBox error={err} />
          <button className="btn primary" type="submit">Post comment</button>
        </form>
      </Card>
    </div>
  );
}
