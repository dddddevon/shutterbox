/**
 * Social features: posts, likes, comments, follows.
 *
 * One function decides who can see a post (canSeePost). Every read path goes through it,
 * and anything you can't see answers 404 (not 403), so ids can't be probed for existence.
 */
import { Router } from "express";
import { z } from "zod";
import type { Comment, FollowRequest, Page, Post, PublicUser, UserCard, Visibility } from "../../../shared/types.js";
import { MAIN_LIFTS } from "../../../shared/types.js";
import { randomId } from "../lib/crypto.js";
import { db, nowIso } from "../lib/db.js";
import { HttpError, notFound, parse, zDate, zId } from "../lib/http.js";
import { assertRate } from "../lib/ratelimit.js";
import { isProfilePublic, publicUser, type UserRow } from "../lib/users.js";

export const socialRouter = Router();

export interface PostRow {
  id: string;
  author_id: string;
  kind: string;
  caption: string;
  media_id: string | null;
  chart_json: string | null;
  pr_json: string | null;
  visibility: Visibility;
  created_at: string;
}

function followStatus(follower: string, followee: string): "none" | "pending" | "accepted" {
  const r = db.prepare("SELECT status FROM follows WHERE follower_id = ? AND followee_id = ?").get(follower, followee) as { status: "pending" | "accepted" } | undefined;
  return r?.status ?? "none";
}

/**
 * Who can see a post:
 *  - the author, always
 *  - "public":    everyone signed in, unless the author's profile is private (then followers only)
 *  - "followers": accepted followers
 *  - "private":   nobody else
 */
export function canSeePost(viewerId: string, post: Pick<PostRow, "author_id" | "visibility">): boolean {
  if (post.author_id === viewerId) return true;
  if (post.visibility === "private") return false;
  const author = db.prepare("SELECT profile_json FROM users WHERE id = ?").get(post.author_id) as Pick<UserRow, "profile_json"> | undefined;
  if (!author) return false;
  if (post.visibility === "public" && isProfilePublic(author)) return true;
  return followStatus(viewerId, post.author_id) === "accepted";
}

const authorStmt = () => db.prepare("SELECT id, handle, profile_json FROM users WHERE id = ?");

function toPost(viewerId: string, p: PostRow): Post {
  const author = authorStmt().get(p.author_id) as Pick<UserRow, "id" | "handle" | "profile_json">;
  const likes = (db.prepare("SELECT COUNT(*) AS n FROM likes WHERE post_id = ?").get(p.id) as { n: number }).n;
  const comments = (db.prepare("SELECT COUNT(*) AS n FROM comments WHERE post_id = ?").get(p.id) as { n: number }).n;
  const mine = !!db.prepare("SELECT 1 FROM likes WHERE post_id = ? AND user_id = ?").get(p.id, viewerId);
  const media = p.media_id ? (db.prepare("SELECT kind FROM media WHERE id = ?").get(p.media_id) as { kind: "image" | "video" } | undefined) : undefined;
  return {
    id: p.id,
    author: publicUser(author),
    kind: p.kind as Post["kind"],
    caption: p.caption,
    mediaId: media ? p.media_id : null,
    mediaType: media?.kind ?? null,
    chart: p.chart_json ? JSON.parse(p.chart_json) : null,
    pr: p.pr_json ? JSON.parse(p.pr_json) : null,
    visibility: p.visibility,
    likeCount: likes,
    commentCount: comments,
    likedByMe: mine,
    createdAt: p.created_at,
  };
}

function visiblePost(viewerId: string, id: string): PostRow {
  const p = db.prepare("SELECT * FROM posts WHERE id = ?").get(id) as PostRow | undefined;
  if (!p || !canSeePost(viewerId, p)) throw notFound();
  return p;
}

/** Cursor = created_at|id of the last item, so paging is stable while new posts arrive. */
function pageOf(viewerId: string, rows: PostRow[], limit: number): Page<Post> {
  const visible = rows.filter((r) => canSeePost(viewerId, r));
  const items = visible.slice(0, limit);
  const last = rows.length > limit ? rows[limit - 1] : undefined;
  return { items: items.map((r) => toPost(viewerId, r)), nextCursor: last ? Buffer.from(`${last.created_at}|${last.id}`).toString("base64url") : null };
}

function decodeCursor(c: unknown): [string, string] {
  if (typeof c !== "string" || !c) return ["9999", "~"];
  const [t, id] = Buffer.from(c, "base64url").toString().split("|");
  return [t ?? "9999", id ?? "~"];
}

const PAGE = 20;

socialRouter.get("/feed", (req, res) => {
  const me = req.user!.id;
  const [t, id] = decodeCursor(req.query.cursor);
  const rows = db.prepare(`
    SELECT p.* FROM posts p
    WHERE (p.author_id = ? OR p.author_id IN (SELECT followee_id FROM follows WHERE follower_id = ? AND status = 'accepted'))
      AND (p.created_at < ? OR (p.created_at = ? AND p.id < ?))
    ORDER BY p.created_at DESC, p.id DESC LIMIT ?`).all(me, me, t, t, id, PAGE + 1) as unknown as PostRow[];
  res.json(pageOf(me, rows, PAGE));
});

socialRouter.get("/explore", (req, res) => {
  const me = req.user!.id;
  const [t, id] = decodeCursor(req.query.cursor);
  const rows = db.prepare(`
    SELECT * FROM posts WHERE visibility = 'public' AND (created_at < ? OR (created_at = ? AND id < ?))
    ORDER BY created_at DESC, id DESC LIMIT ?`).all(t, t, id, (PAGE + 1) * 3) as unknown as PostRow[];
  // Over-fetch because posts from private profiles are filtered out.
  const visible = rows.filter((r) => canSeePost(me, r));
  const items = visible.slice(0, PAGE);
  const last = items.length === PAGE ? items[PAGE - 1]! : null;
  res.json({ items: items.map((r) => toPost(me, r)), nextCursor: last ? Buffer.from(`${last.created_at}|${last.id}`).toString("base64url") : null });
});

const zPostInput = z.strictObject({
  kind: z.enum(["progress", "pr", "video", "text"]),
  caption: z.string().trim().max(2200),
  mediaId: zId.nullish(),
  chart: z.strictObject({
    lift: z.enum(MAIN_LIFTS),
    points: z.array(z.strictObject({ date: zDate, e1rm: z.number().min(0).max(700) })).max(400),
  }).nullish(),
  pr: z.strictObject({ lift: z.enum(MAIN_LIFTS), weightKg: z.number().min(0).max(700), reps: z.number().int().min(1).max(50) }).nullish(),
  visibility: z.enum(["private", "followers", "public"]),
});

socialRouter.post("/posts", (req, res) => {
  const me = req.user!.id;
  const body = parse(zPostInput, req.body);
  assertRate(`post:${me}`, 30, 60 * 60_000);
  if (body.mediaId) {
    const owned = db.prepare("SELECT 1 FROM media WHERE id = ? AND owner_id = ?").get(body.mediaId, me);
    if (!owned) throw new HttpError(400, "invalid_media");
  }
  if (!body.caption && !body.mediaId && !body.chart && !body.pr) throw new HttpError(400, "empty_post");
  const id = randomId();
  db.prepare(`INSERT INTO posts (id, author_id, kind, caption, media_id, chart_json, pr_json, visibility, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, me, body.kind, body.caption, body.mediaId ?? null, body.chart ? JSON.stringify(body.chart) : null,
      body.pr ? JSON.stringify(body.pr) : null, body.visibility, nowIso());
  res.status(201).json(toPost(me, visiblePost(me, id)));
});

socialRouter.get("/posts/:id", (req, res) => {
  const me = req.user!.id;
  res.json(toPost(me, visiblePost(me, parse(zId, req.params.id))));
});

socialRouter.delete("/posts/:id", (req, res) => {
  const me = req.user!.id;
  const r = db.prepare("DELETE FROM posts WHERE id = ? AND author_id = ?").run(parse(zId, req.params.id), me);
  if (r.changes === 0) throw notFound();
  res.json({ ok: true });
});

function likeState(me: string, postId: string) {
  const likeCount = (db.prepare("SELECT COUNT(*) AS n FROM likes WHERE post_id = ?").get(postId) as { n: number }).n;
  const likedByMe = !!db.prepare("SELECT 1 FROM likes WHERE post_id = ? AND user_id = ?").get(postId, me);
  return { likeCount, likedByMe };
}

socialRouter.post("/posts/:id/like", (req, res) => {
  const me = req.user!.id;
  const p = visiblePost(me, parse(zId, req.params.id));
  db.prepare("INSERT OR IGNORE INTO likes (post_id, user_id, created_at) VALUES (?, ?, ?)").run(p.id, me, nowIso());
  res.json(likeState(me, p.id));
});

socialRouter.delete("/posts/:id/like", (req, res) => {
  const me = req.user!.id;
  const p = visiblePost(me, parse(zId, req.params.id));
  db.prepare("DELETE FROM likes WHERE post_id = ? AND user_id = ?").run(p.id, me);
  res.json(likeState(me, p.id));
});

socialRouter.get("/posts/:id/comments", (req, res) => {
  const me = req.user!.id;
  const p = visiblePost(me, parse(zId, req.params.id));
  const rows = db.prepare(`SELECT c.id, c.body, c.created_at, u.id AS uid, u.handle, u.profile_json
                           FROM comments c JOIN users u ON u.id = c.author_id WHERE c.post_id = ? ORDER BY c.created_at LIMIT 500`)
    .all(p.id) as { id: string; body: string; created_at: string; uid: string; handle: string; profile_json: string }[];
  const out: Comment[] = rows.map((r) => ({ id: r.id, body: r.body, createdAt: r.created_at, author: publicUser({ id: r.uid, handle: r.handle, profile_json: r.profile_json }) }));
  res.json(out);
});

socialRouter.post("/posts/:id/comments", (req, res) => {
  const me = req.user!.id;
  const p = visiblePost(me, parse(zId, req.params.id));
  const { body } = parse(z.strictObject({ body: z.string().trim().min(1).max(1000) }), req.body);
  assertRate(`comment:${me}`, 60, 60 * 60_000);
  const id = randomId();
  db.prepare("INSERT INTO comments (id, post_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?)").run(id, p.id, me, body, nowIso());
  const author = authorStmt().get(me) as Pick<UserRow, "id" | "handle" | "profile_json">;
  res.status(201).json({ id, body, createdAt: nowIso(), author: publicUser(author) } satisfies Comment);
});

socialRouter.delete("/comments/:id", (req, res) => {
  const me = req.user!.id;
  const id = parse(zId, req.params.id);
  // The comment's author or the post's author may delete it.
  const r = db.prepare(`DELETE FROM comments WHERE id = ? AND (author_id = ? OR post_id IN (SELECT id FROM posts WHERE author_id = ?))`).run(id, me, me);
  if (r.changes === 0) throw notFound();
  res.json({ ok: true });
});

/* ---------------- Users & follows ---------------- */

const zHandle = z.string().regex(/^[a-z0-9_]{3,20}$/);

function userByHandle(handle: string): UserRow {
  const u = db.prepare("SELECT * FROM users WHERE handle = ?").get(parse(zHandle, handle)) as UserRow | undefined;
  if (!u) throw notFound();
  return u;
}

function userCard(me: string, u: UserRow): UserCard {
  const followers = (db.prepare("SELECT COUNT(*) AS n FROM follows WHERE followee_id = ? AND status = 'accepted'").get(u.id) as { n: number }).n;
  const following = (db.prepare("SELECT COUNT(*) AS n FROM follows WHERE follower_id = ? AND status = 'accepted'").get(u.id) as { n: number }).n;
  const myFollow = followStatus(me, u.id);
  const isMe = me === u.id;
  return {
    ...publicUser(u),
    bio: JSON.parse(u.profile_json).bio ?? null,
    followers,
    following,
    myFollow,
    isMe,
    canSeePosts: isMe || isProfilePublic(u) || myFollow === "accepted",
  };
}

socialRouter.get("/users/search", (req, res) => {
  const q = parse(z.object({ q: z.string().trim().min(2).max(30) }), req.query).q.toLowerCase().replace(/[%_\\]/g, "");
  const rows = db.prepare("SELECT id, handle, profile_json FROM users WHERE handle LIKE ? ORDER BY handle LIMIT 20").all(`${q}%`) as Pick<UserRow, "id" | "handle" | "profile_json">[];
  res.json(rows.map(publicUser) satisfies PublicUser[]);
});

socialRouter.get("/users/:handle", (req, res) => {
  res.json(userCard(req.user!.id, userByHandle(String(req.params.handle))));
});

socialRouter.get("/users/:handle/posts", (req, res) => {
  const me = req.user!.id;
  const u = userByHandle(String(req.params.handle));
  const [t, id] = decodeCursor(req.query.cursor);
  const rows = db.prepare(`SELECT * FROM posts WHERE author_id = ? AND (created_at < ? OR (created_at = ? AND id < ?))
                           ORDER BY created_at DESC, id DESC LIMIT ?`).all(u.id, t, t, id, PAGE + 1) as unknown as PostRow[];
  res.json(pageOf(me, rows, PAGE));
});

socialRouter.post("/users/:handle/follow", (req, res) => {
  const me = req.user!.id;
  const u = userByHandle(String(req.params.handle));
  if (u.id === me) throw new HttpError(400, "cannot_follow_self");
  assertRate(`follow:${me}`, 100, 60 * 60_000);
  const status = isProfilePublic(u) ? "accepted" : "pending";
  db.prepare("INSERT OR IGNORE INTO follows (follower_id, followee_id, status, created_at) VALUES (?, ?, ?, ?)").run(me, u.id, status, nowIso());
  res.json(userCard(me, u));
});

socialRouter.delete("/users/:handle/follow", (req, res) => {
  const me = req.user!.id;
  const u = userByHandle(String(req.params.handle));
  db.prepare("DELETE FROM follows WHERE follower_id = ? AND followee_id = ?").run(me, u.id);
  res.json(userCard(me, u));
});

socialRouter.get("/follow-requests", (req, res) => {
  const rows = db.prepare(`SELECT u.id, u.handle, u.profile_json, f.created_at FROM follows f JOIN users u ON u.id = f.follower_id
                           WHERE f.followee_id = ? AND f.status = 'pending' ORDER BY f.created_at DESC`).all(req.user!.id) as (Pick<UserRow, "id" | "handle" | "profile_json"> & { created_at: string })[];
  res.json(rows.map((r) => ({ from: publicUser(r), createdAt: r.created_at })) satisfies FollowRequest[]);
});

socialRouter.post("/follow-requests/:userId/accept", (req, res) => {
  const r = db.prepare("UPDATE follows SET status = 'accepted' WHERE follower_id = ? AND followee_id = ? AND status = 'pending'").run(parse(zId, req.params.userId), req.user!.id);
  if (r.changes === 0) throw notFound();
  res.json({ ok: true });
});

socialRouter.post("/follow-requests/:userId/decline", (req, res) => {
  const r = db.prepare("DELETE FROM follows WHERE follower_id = ? AND followee_id = ? AND status = 'pending'").run(parse(zId, req.params.userId), req.user!.id);
  if (r.changes === 0) throw notFound();
  res.json({ ok: true });
});
