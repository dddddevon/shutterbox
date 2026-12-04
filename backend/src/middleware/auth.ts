// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { db } from "../lib/db.js";
import { HttpError } from "../lib/http.js";
import type { Me } from "../lib/access.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      me?: Me;
    }
  }
}

export const COOKIE = "sb_session";
const SECRET = process.env.JWT_SECRET ?? "dev-only-change-me";

export function signSession(userId: number) {
  return jwt.sign({ sub: String(userId) }, SECRET, { expiresIn: "7d" });
}

export const cookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production", // HTTPS-only cookie when deployed
  maxAge: 7 * 24 * 3600 * 1000,
};

// Who you are when you haven't picked anyone in "Viewing as": the attacker account.
const DEFAULT_USER = process.env.DEFAULT_LAB_USER ?? "eve";
const userFields = { id: true, role: true, username: true, bannedAt: true } as const;

/**
 * Works out which lab user this request acts as: the one chosen with /api/auth/switch
 * (signed cookie), otherwise the default user. There are no passwords in this lab.
 */
export async function loadUser(req: Request, _res: Response, next: NextFunction) {
  if (!process.env.DATABASE_URL) return next(); // no database yet: app.ts answers with a clear 503
  let user = null;
  const token = req.cookies?.[COOKIE];
  if (token) {
    try {
      const payload = jwt.verify(token, SECRET) as { sub: string };
      user = await db.user.findUnique({ where: { id: Number(payload.sub) }, select: userFields });
    } catch {
      /* invalid or expired cookie: fall back to the default user */
    }
  }
  if (!user) user = await db.user.findUnique({ where: { username: DEFAULT_USER }, select: userFields });
  if (user && !user.bannedAt) req.me = { id: user.id, role: user.role, username: user.username };
  next();
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.me) throw new HttpError(401, "No active lab user. Pick one in \"Viewing as\", or reset the lab data");
  next();
}

/** Narrow req.me after requireAuth has run. */
export function me(req: Request): Me {
  if (!req.me) throw new HttpError(401, "No active lab user");
  return req.me;
}
