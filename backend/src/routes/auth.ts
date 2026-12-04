// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
import { Router } from "express";
import { z } from "zod";
import { db } from "../lib/db.js";
import { notFound } from "../lib/http.js";
import { COOKIE, cookieOptions, me, requireAuth, signSession } from "../middleware/auth.js";

// There is no sign-up, log-in or password. Every visitor uses the app as one of the seeded
// lab users: "eve" by default. The sidebar's "Viewing as" menu switches between them so you
// can see an attack from the victim's side, or use the admin panel as "admin".
export const auth = Router();

/** The lab users you can act as. */
auth.get("/users", async (_req, res) => {
  const list = await db.user.findMany({
    where: { bannedAt: null },
    select: { id: true, username: true, displayName: true, role: true },
    orderBy: { id: "asc" },
  });
  res.json(list);
});

/** Act as another lab user. A signed cookie remembers the choice. */
auth.post("/switch", async (req, res) => {
  const { username } = z.object({ username: z.string() }).parse(req.body);
  const user = await db.user.findUnique({ where: { username } });
  if (!user || user.bannedAt) throw notFound("No active lab user with that name");
  res.cookie(COOKIE, signSession(user.id), cookieOptions);
  res.json({ id: user.id, username: user.username, role: user.role });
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
