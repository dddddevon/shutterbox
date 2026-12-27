/** One post in a feed. All user text is rendered as React text (auto-escaped), never as HTML. */
import { useState } from "react";
import { Link } from "react-router-dom";
import type { Post, PublicUser, Units } from "../../../shared/types";
import { del, errorMessage, post as apiPost } from "../lib/api";
import { LIFT_LABEL, timeAgo } from "../lib/format";
import { fmtW } from "../lib/units";
import { Icon } from "./Icon";
import { Sparkline } from "./charts/Sparkline";

export function Avatar({ user, size = "" }: { user: PublicUser; size?: "" | "lg" }) {
  return user.avatarId
    ? <img className={`avatar ${size}`} src={`/api/media/${user.avatarId}`} alt="" loading="lazy" />
    : <span className={`avatar ${size}`} aria-hidden="true">{user.displayName[0]?.toUpperCase() ?? "?"}</span>;
}

const VIS_LABEL = { private: "Only me", followers: "Followers", public: "Public" } as const;

export function PostCard({ post, units, meId, onDeleted, linkToPost = true }: { post: Post; units: Units; meId: string; onDeleted?: () => void; linkToPost?: boolean }) {
  const [p, setP] = useState(post);
  const [err, setErr] = useState<string | null>(null);

  const toggleLike = async () => {
    setErr(null);
    try {
      const r = p.likedByMe
        ? await del<{ likeCount: number; likedByMe: boolean }>(`/posts/${p.id}/like`)
        : await apiPost<{ likeCount: number; likedByMe: boolean }>(`/posts/${p.id}/like`);
      setP({ ...p, ...r });
    } catch (e) { setErr(errorMessage(e)); }
  };

  return (
    <article className="card post" aria-label={`Post by ${p.author.displayName}`}>
      <header className="post-head">
        <Avatar user={p.author} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <Link to={`/u/${p.author.handle}`}><strong>{p.author.displayName}</strong></Link>
          <div className="small muted">@{p.author.handle} · {timeAgo(p.createdAt)} · {VIS_LABEL[p.visibility]}</div>
        </div>
        {p.author.id === meId && onDeleted && (
          <button className="iconbtn" aria-label="Delete post" onClick={async () => {
            if (!confirm("Delete this post?")) return;
            try { await del(`/posts/${p.id}`); onDeleted(); } catch (e) { setErr(errorMessage(e)); }
          }}><Icon name="trash" /></button>
        )}
      </header>
      {p.caption && <div className="post-body">{p.caption}</div>}
      {p.pr && (
        <div className="pr-badge">
          <div className="small muted">New PR · {LIFT_LABEL[p.pr.lift]}</div>
          <div className="hero">{fmtW(p.pr.weightKg, units, { digits: 1 })} × {p.pr.reps}</div>
        </div>
      )}
      {p.chart && <Sparkline chart={p.chart} units={units} />}
      {p.mediaId && (
        <div className="post-media">
          {p.mediaType === "video"
            ? <video src={`/api/media/${p.mediaId}`} controls playsInline preload="metadata" />
            : <img src={`/api/media/${p.mediaId}`} alt={p.caption ? `Photo: ${p.caption.slice(0, 80)}` : "Photo"} loading="lazy" />}
        </div>
      )}
      <footer className="post-foot">
        <button className={`iconbtn ${p.likedByMe ? "liked" : ""}`} aria-pressed={p.likedByMe} aria-label={p.likedByMe ? "Unlike" : "Like"} onClick={toggleLike}>
          <Icon name="heart" filled={p.likedByMe} /> <span className="num">{p.likeCount}</span>
        </button>
        {linkToPost ? (
          <Link className="iconbtn" to={`/post/${p.id}`} aria-label={`${p.commentCount} comments`}><Icon name="comment" /> <span className="num">{p.commentCount}</span></Link>
        ) : (
          <span className="iconbtn"><Icon name="comment" /> <span className="num">{p.commentCount}</span></span>
        )}
        {err && <span className="small" role="alert">{err}</span>}
      </footer>
    </article>
  );
}
