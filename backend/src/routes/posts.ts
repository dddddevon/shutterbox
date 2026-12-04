// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
import { Router } from "express";
import { z } from "zod";
import { db } from "../lib/db.js";
import { HttpError, forbidden, intParam, notFound } from "../lib/http.js";
import { canView, isAdmin, isOwner } from "../lib/access.js";
import { isVulnerable } from "../lib/lab.js";
import { postInclude, publicUser, toPostDto } from "../lib/dto.js";
import { upload } from "../lib/uploads.js";
import { me, requireAuth } from "../middleware/auth.js";

export const posts = Router();

const PAGE = 20;

/** Chronological feed from people you follow, plus your own posts. No ads, no ranking. */
posts.get("/feed", requireAuth, async (req, res) => {
  const current = me(req);
  const following = await db.follow.findMany({ where: { followerId: current.id }, select: { followingId: true } });
  const ids = [current.id, ...following.map((f) => f.followingId)];
  const before = req.query.before ? Number(req.query.before) : undefined;
  const list = await db.post.findMany({
    where: { authorId: { in: ids }, author: { bannedAt: null }, ...(before ? { id: { lt: before } } : {}) },
    select: postInclude,
    orderBy: { id: "desc" },
    take: PAGE,
  });
  res.json(await Promise.all(list.map((p) => toPostDto(p, current))));
});

/** Public posts from everyone, newest first. */
posts.get("/explore", async (req, res) => {
  const list = await db.post.findMany({
    where: { visibility: { in: ["public", "subscribers"] }, author: { isPrivate: false, bannedAt: null } },
    select: postInclude,
    orderBy: { id: "desc" },
    take: 60,
  });
  res.json(await Promise.all(list.map((p) => toPostDto(p, req.me))));
});

const createBody = z.object({
  caption: z.string().max(2200).default(""),
  visibility: z.enum(["public", "followers", "subscribers"]).default("public"),
});

posts.post("/posts", requireAuth, upload.single("image"), async (req, res) => {
  const current = me(req);
  if (!req.file) throw new HttpError(400, "Choose an image to upload");
  const body = createBody.parse(req.body);
  if (body.visibility === "subscribers" && current.role === "user") {
    throw new HttpError(400, "Set a subscription price in Settings before posting subscriber-only content");
  }
  const post = await db.post.create({
    data: { authorId: current.id, imageData: req.file.buffer, imageMime: req.file.mimetype, ...body },
    select: postInclude,
  });
  res.status(201).json(await toPostDto(post, current));
});

// IDOR-1: in vuln mode the post is returned unlocked no matter who asks.
posts.get("/posts/:id", async (req, res) => {
  const post = await db.post.findUnique({ where: { id: intParam(req) }, select: postInclude });
  if (!post) throw notFound("Post not found");
  const dto = await toPostDto(post, req.me, isVulnerable("IDOR-1"));
  if (dto.locked) {
    return res.status(403).json({
      error: post.visibility === "subscribers" ? "Subscribe to see this post" : "Follow to see this post",
      post: dto,
    });
  }
  res.json(dto);
});

// IDOR-1 (same flaw): the image itself is served without the visibility check.
posts.get("/posts/:id/image", async (req, res) => {
  const post = await db.post.findUnique({ where: { id: intParam(req) }, include: { author: { select: { isPrivate: true } } } });
  if (!post) throw notFound("Post not found");
  if (!isVulnerable("IDOR-1") && !(await canView(req.me, post))) throw forbidden("Locked");
  res.set("Cache-Control", "private, no-store");
  res.set("Content-Type", post.imageMime);
  res.set("X-Content-Type-Options", "nosniff");
  res.send(Buffer.from(post.imageData));
});

// IDOR-3: in vuln mode any logged-in user can delete any post.
posts.delete("/posts/:id", requireAuth, async (req, res) => {
  const current = me(req);
  const post = await db.post.findUnique({ where: { id: intParam(req) }, select: { id: true, authorId: true } });
  if (!post) throw notFound("Post not found");
  if (!isVulnerable("IDOR-3") && !isOwner(current, post.authorId) && !isAdmin(current)) {
    throw forbidden("You can only delete your own posts");
  }
  await db.post.delete({ where: { id: post.id } });
  res.status(204).end();
});

async function viewablePost(req: Parameters<typeof intParam>[0]) {
  const post = await db.post.findUnique({
    where: { id: intParam(req) },
    select: { id: true, authorId: true, visibility: true, author: { select: { isPrivate: true } } },
  });
  if (!post) throw notFound("Post not found");
  if (!(await canView(req.me, post))) throw forbidden("You can't interact with this post");
  return post;
}

posts.post("/posts/:id/like", requireAuth, async (req, res) => {
  const post = await viewablePost(req);
  await db.like.upsert({
    where: { userId_postId: { userId: me(req).id, postId: post.id } },
    create: { userId: me(req).id, postId: post.id },
    update: {},
  });
  res.status(204).end();
});

posts.delete("/posts/:id/like", requireAuth, async (req, res) => {
  const id = intParam(req);
  await db.like.deleteMany({ where: { userId: me(req).id, postId: id } });
  res.status(204).end();
});

posts.get("/posts/:id/comments", async (req, res) => {
  const post = await viewablePost(req);
  const list = await db.comment.findMany({
    where: { postId: post.id },
    include: { author: { select: publicUser } },
    orderBy: { createdAt: "asc" },
  });
  res.json(list);
});

posts.post("/posts/:id/comments", requireAuth, async (req, res) => {
  const post = await viewablePost(req);
  const { body } = z.object({ body: z.string().trim().min(1).max(500) }).parse(req.body);
  const c = await db.comment.create({
    data: { postId: post.id, authorId: me(req).id, body },
    include: { author: { select: publicUser } },
  });
  res.status(201).json(c);
});

posts.post("/posts/:id/report", requireAuth, async (req, res) => {
  const post = await viewablePost(req);
  const { reason } = z.object({ reason: z.string().trim().min(3).max(300) }).parse(req.body);
  await db.report.create({ data: { postId: post.id, reporterId: me(req).id, reason } });
  res.status(201).json({ ok: true });
});
