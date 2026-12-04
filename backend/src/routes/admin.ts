// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { db } from "../lib/db.js";
import { HttpError, intParam, notFound } from "../lib/http.js";
import { isVulnerable, labStatus } from "../lib/lab.js";
import { publicUser } from "../lib/dto.js";
import { resetAndSeed } from "../lib/seedData.js";
import { me, requireAuth } from "../middleware/auth.js";
import { requireAdmin } from "../middleware/requireAdmin.js";

export const admin = Router();

async function audit(req: Request, action: string, target: string) {
  await db.auditLog.create({ data: { adminId: me(req).id, action, target } });
}

// IDOR-6: this one route is guarded by "logged in" only in vuln mode. The admin UI hides
// the button from normal users, but the API is what decides, and here it doesn't.
function adminOrVuln(req: Request, res: Response, next: NextFunction) {
  if (isVulnerable("IDOR-6")) return requireAuth(req, res, next);
  return requireAdmin(req, res, next);
}

const userPatch = z.object({
  role: z.enum(["user", "creator", "admin"]).optional(),
  banned: z.boolean().optional(),
});

admin.patch("/users/:id", adminOrVuln, async (req, res) => {
  const id = intParam(req);
  const body = userPatch.parse(req.body);
  const target = await db.user.findUnique({ where: { id } });
  if (!target) throw notFound("No such user");
  const updated = await db.user.update({
    where: { id },
    data: {
      ...(body.role ? { role: body.role } : {}),
      ...(body.banned !== undefined ? { bannedAt: body.banned ? new Date() : null } : {}),
    },
    select: { id: true, username: true, role: true, bannedAt: true },
  });
  await audit(req, body.banned !== undefined ? (body.banned ? "ban" : "unban") : `set role ${body.role}`, `user:${id}`);
  res.json(updated);
});

/* Everything below is admin-only in both modes. */
admin.use(requireAdmin);

admin.get("/stats", async (_req, res) => {
  const [users, creators, posts, activeSubs, revenue, openReports] = await Promise.all([
    db.user.count(),
    db.user.count({ where: { role: "creator" } }),
    db.post.count(),
    db.subscription.count({ where: { status: "active" } }),
    db.invoice.aggregate({ _sum: { amountCents: true } }),
    db.report.count({ where: { resolvedAt: null } }),
  ]);
  res.json({ users, creators, posts, activeSubs, revenueCents: revenue._sum.amountCents ?? 0, openReports });
});

admin.get("/users", async (req, res) => {
  const q = String(req.query.q ?? "").trim();
  const list = await db.user.findMany({
    where: q ? { OR: [{ username: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] } : {},
    select: {
      id: true,
      username: true,
      email: true,
      role: true,
      bannedAt: true,
      createdAt: true,
      _count: { select: { posts: true, followers: true, subscribers: true } },
    },
    orderBy: { id: "asc" },
  });
  res.json(list);
});

admin.get("/reports", async (_req, res) => {
  const list = await db.report.findMany({
    where: { resolvedAt: null },
    include: {
      reporter: { select: publicUser },
      post: { select: { id: true, caption: true, author: { select: publicUser } } },
    },
    orderBy: { createdAt: "desc" },
  });
  res.json(list.map((r) => ({ ...r, post: { ...r.post, imageUrl: `/api/posts/${r.post.id}/image` } })));
});

admin.post("/reports/:id/dismiss", async (req, res) => {
  const id = intParam(req);
  await db.report.update({ where: { id }, data: { resolvedAt: new Date() } });
  await audit(req, "dismiss report", `report:${id}`);
  res.status(204).end();
});

admin.delete("/posts/:id", async (req, res) => {
  const id = intParam(req);
  const post = await db.post.findUnique({ where: { id }, select: { id: true } });
  if (!post) throw notFound("Post not found");
  await db.post.delete({ where: { id } });
  await audit(req, "remove post", `post:${id}`);
  res.status(204).end();
});

admin.get("/subscriptions", async (_req, res) => {
  const list = await db.subscription.findMany({
    where: { status: { not: "pending" } },
    include: { subscriber: { select: publicUser }, creator: { select: publicUser }, _count: { select: { invoices: true } } },
    orderBy: { id: "desc" },
  });
  res.json(list);
});

admin.post("/subscriptions/:id/cancel", async (req, res) => {
  const id = intParam(req);
  const updated = await db.subscription.update({ where: { id }, data: { status: "canceled" } });
  await audit(req, "cancel subscription", `subscription:${id}`);
  res.json(updated);
});

admin.get("/audit", async (_req, res) => {
  const list = await db.auditLog.findMany({
    include: { admin: { select: publicUser } },
    orderBy: { id: "desc" },
    take: 200,
  });
  res.json(list);
});

admin.get("/lab", (_req, res) => res.json(labStatus()));

admin.post("/lab/reset", async (_req, res) => {
  if (process.env.ALLOW_LAB_RESET === "false") throw new HttpError(403, "Reset is disabled");
  await resetAndSeed();
  res.json({ ok: true });
});
