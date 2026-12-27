/** HTTP helpers: typed errors, request validation, client IP handling. */
import type { NextFunction, Request, Response } from "express";
import { z } from "zod";

export class HttpError extends Error {
  constructor(public status: number, message: string, public issues?: { path: string; message: string }[]) {
    super(message);
  }
}

export const notFound = () => new HttpError(404, "not_found");
export const forbidden = (msg = "forbidden") => new HttpError(403, msg);
export const badRequest = (msg = "bad_request") => new HttpError(400, msg);

/** Parse and validate input. Unknown keys are rejected (z.strictObject), which blocks mass assignment. */
export function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const r = schema.safeParse(value);
  if (!r.success) {
    throw new HttpError(400, "invalid_input", r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
  }
  return r.data;
}

/** Final error handler: never leaks stack traces or internal messages to the client. */
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, ...(err.issues ? { issues: err.issues } : {}) });
    return;
  }
  const e = err as { type?: string; status?: number };
  if (e?.type === "entity.too.large") { res.status(413).json({ error: "too_large" }); return; }
  if (e?.type === "entity.parse.failed") { res.status(400).json({ error: "invalid_json" }); return; }
  console.error(`[${(req as any).id ?? "-"}] unhandled error`, err);
  res.status(500).json({ error: "internal_error" });
}

/** Coarse IP for display and audit: drops the last octet / last 80 bits so we don't store full IPs. */
export function ipPrefix(ip: string | undefined): string | null {
  if (!ip) return null;
  const v4 = ip.replace(/^::ffff:/, "");
  if (/^\d+\.\d+\.\d+\.\d+$/.test(v4)) return v4.split(".").slice(0, 3).join(".") + ".x";
  return ip.split(":").slice(0, 3).join(":") + "::x";
}

/* Common schemas */
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD").refine((s) => !Number.isNaN(Date.parse(s + "T00:00:00Z")), "invalid date");
export const zId = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, "invalid id");
