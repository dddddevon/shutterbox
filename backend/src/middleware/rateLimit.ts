import type { NextFunction, Request, Response } from "express";
import { HttpError } from "../lib/http.js";

/** Tiny in-memory fixed-window limiter. Enough for a single-process lab. */
export function rateLimit({ windowMs, max }: { windowMs: number; max: number }) {
  const hits = new Map<string, { count: number; reset: number }>();
  return (req: Request, _res: Response, next: NextFunction) => {
    const key = `${req.ip}:${req.path}`;
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || entry.reset < now) {
      hits.set(key, { count: 1, reset: now + windowMs });
      return next();
    }
    entry.count += 1;
    if (entry.count > max) throw new HttpError(429, "Too many attempts, try again in a minute");
    next();
  };
}
