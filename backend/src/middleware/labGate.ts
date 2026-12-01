import crypto from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { HttpError } from "../lib/http.js";

// A site-wide password in front of the whole lab, for when it runs on the public internet.
// Set LAB_GATE_PASSWORD to turn it on. Visitors see a "Lab password" screen first; after that
// a cookie lets them through and the app's own logins work as usual.
// Scripts can send HTTP Basic auth instead (user "lab", or LAB_GATE_USER).
const password = process.env.LAB_GATE_PASSWORD ?? "";
const user = process.env.LAB_GATE_USER ?? "lab";
export const gateEnabled = password.length > 0;

export const GATE_COOKIE = "sb_gate";
const SECRET = process.env.JWT_SECRET ?? "dev-only-change-me";
// The cookie holds a keyed hash of the password, so changing the password signs everyone out.
const gateToken = () => crypto.createHmac("sha256", SECRET).update(`gate:${password}`).digest("hex");

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

function passes(req: Request) {
  const cookie = req.cookies?.[GATE_COOKIE];
  if (typeof cookie === "string" && same(cookie, gateToken())) return true;
  const header = req.headers.authorization ?? "";
  if (header.startsWith("Basic ")) {
    const [u, ...rest] = Buffer.from(header.slice(6), "base64").toString().split(":");
    return same(u, user) && same(rest.join(":"), password);
  }
  return false;
}

// Paths that stay open so the gate screen and the host's health check work.
const OPEN = new Set(["/api/health", "/api/gate"]);

export function labGate(req: Request, res: Response, next: NextFunction) {
  if (!gateEnabled || OPEN.has(req.path) || passes(req)) return next();
  res.status(401).json({ error: "Enter the lab password first", gate: true });
}

/** GET /api/gate tells the frontend whether to show the password screen; POST unlocks. */
export const gate = Router();

gate.get("/", (req, res) => res.json({ enabled: gateEnabled, unlocked: !gateEnabled || passes(req) }));

gate.post("/", (req, res) => {
  if (!gateEnabled) return res.json({ unlocked: true });
  const { password: given } = z.object({ password: z.string() }).parse(req.body);
  if (!same(given, password)) throw new HttpError(401, "Wrong lab password");
  res.cookie(GATE_COOKIE, gateToken(), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 30 * 24 * 3600 * 1000,
  });
  res.json({ unlocked: true });
});
