// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
import { Router } from "express";
import { z } from "zod";
import { db } from "../lib/db.js";
import { forbidden, intParam, notFound } from "../lib/http.js";
import { isFollowing, hasActiveSubscription } from "../lib/access.js";
import { isVulnerable } from "../lib/lab.js";
import { postInclude, toPostDto } from "../lib/dto.js";
import { me, requireAuth } from "../middleware/auth.js";

export const users = Router();

users.get("/search", async (req, res) => {
  const q = String(req.query.q ?? "").trim();
  if (!q) return res.json([]);
  const found = await db.user.findMany({
    where: { OR: [{ username: { contains: q, mode: "insensitive" } }, { displayName: { contains: q, mode: "insensitive" } }], bannedAt: null },
    select: { id: true, username: true, displayName: true, role: true },
    take: 20,
  });
  res.json(found);
});

users.get("/:username", async (req, res) => {
  const user = await db.user.findUnique({
    where: { username: req.params.username },
    select: {
      id: true,
      username: true,
      displayName: true,
      bio: true,
      role: true,
      isPrivate: true,
      subscriptionPriceCents: true,
      bannedAt: true,
      _count: { select: { posts: true, followers: true, following: true } },
    },
  });
  if (!user || user.bannedAt) throw notFound("No user with that name");
  const viewer = req.me;
  const followedByMe = viewer ? await isFollowing(viewer.id, user.id) : false;
  const subscribedByMe = viewer ? await hasActiveSubscription(viewer.id, user.id) : false;
  const posts = await db.post.findMany({
    where: { authorId: user.id },
    select: postInclude,
    orderBy: { createdAt: "desc" },
  });
  const { bannedAt: _b, ...profile } = user;
  res.json({
    ...profile,
    followedByMe,
    subscribedByMe,
    isMe: viewer?.id === user.id,
    posts: await Promise.all(posts.map((p) => toPostDto(p, viewer))),
  });
});

const profileBody = z.object({
  displayName: z.string().max(50).optional(),
  bio: z.string().max(300).optional(),
  email: z.string().email().optional(),
  isPrivate: z.boolean().optional(),
  // Setting a price turns the account into a creator; null turns subscriptions off.
  subscriptionPriceCents: z.number().int().min(100).max(10_000).nullable().optional(),
});

// IDOR-2: the id comes from the URL. In vuln mode we never compare it with the logged-in user.
users.patch("/:id", requireAuth, async (req, res) => {
  const id = intParam(req);
  const current = me(req);
  if (!isVulnerable("IDOR-2") && id !== current.id) throw forbidden("You can only edit your own profile");

  const target = await db.user.findUnique({ where: { id } });
  if (!target) throw notFound("No such user");
  const body = profileBody.parse(req.body);

  const data: Record<string, unknown> = { ...body };
  if (body.subscriptionPriceCents !== undefined && target.role !== "admin") {
    data.role = body.subscriptionPriceCents === null ? "user" : "creator";
  }
  const updated = await db.user.update({
    where: { id },
    data,
    select: { id: true, username: true, email: true, displayName: true, bio: true, isPrivate: true, role: true, subscriptionPriceCents: true },
  });
  res.json(updated);
});
