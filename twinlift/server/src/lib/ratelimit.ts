/**
 * In-memory rate limiting (fixed window). Good for a single server; with several servers,
 * keep the same interface but store counters in Redis.
 */
import type { NextFunction, Request, Response } from "express";
import { HttpError } from "./http.js";

const buckets = new Map<string, { count: number; resetAt: number }>();

/** Returns true if allowed. */
export function hit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  b.count++;
  return b.count <= limit;
}

export function assertRate(key: string, limit: number, windowMs: number) {
  if (!hit(key, limit, windowMs)) throw new HttpError(429, "rate_limited");
}

/** Express middleware: per-IP limit for a route group. */
export function limitByIp(name: string, limit: number, windowMs: number) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!hit(`${name}:${req.ip}`, limit, windowMs)) return next(new HttpError(429, "rate_limited"));
    next();
  };
}

export function resetRateLimits() { buckets.clear(); }

// Sweep expired buckets so memory stays bounded.
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
}, 60_000).unref();
