import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { db } from "../lib/db.js";
import { HttpError } from "../lib/http.js";
import { COOKIE, cookieOptions, me, requireAuth, signSession } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";

export const auth = Router();

const registerBody = z.object({
  username: z.string().regex(/^[a-z0-9_.]{3,24}$/, "3 to 24 lowercase letters, digits, dots or underscores"),
  email: z.string().email(),
  password: z.string().min(8, "Use at least 8 characters"),
  displayName: z.string().max(50).optional(),
});

auth.post("/register", rateLimit({ windowMs: 60_000, max: 10 }), async (req, res) => {
  const body = registerBody.parse(req.body);
  const taken = await db.user.findFirst({
    where: { OR: [{ username: body.username }, { email: body.email }] },
  });
  if (taken) throw new HttpError(409, "That username or email is already registered");
  const user = await db.user.create({
    data: {
      username: body.username,
      email: body.email,
      displayName: body.displayName ?? body.username,
      passwordHash: await bcrypt.hash(body.password, 10),
    },
  });
  res.cookie(COOKIE, signSession(user.id), cookieOptions);
  res.status(201).json({ id: user.id, username: user.username, role: user.role });
});

const loginBody = z.object({ username: z.string(), password: z.string() });

auth.post("/login", rateLimit({ windowMs: 60_000, max: 10 }), async (req, res) => {
  const body = loginBody.parse(req.body);
  const user = await db.user.findUnique({ where: { username: body.username } });
  if (!user || !(await bcrypt.compare(body.password, user.passwordHash))) {
    throw new HttpError(401, "Wrong username or password");
  }
  if (user.bannedAt) throw new HttpError(403, "This account has been banned");
  res.cookie(COOKIE, signSession(user.id), cookieOptions);
  res.json({ id: user.id, username: user.username, role: user.role });
});

auth.post("/logout", (_req, res) => {
  res.clearCookie(COOKIE);
  res.status(204).end();
});

auth.get("/me", requireAuth, async (req, res) => {
  const user = await db.user.findUnique({
    where: { id: me(req).id },
    select: {
      id: true,
      username: true,
      email: true,
      displayName: true,
      bio: true,
      role: true,
      isPrivate: true,
      subscriptionPriceCents: true,
    },
  });
  res.json(user);
});
