/**
 * Sessions.
 *
 * The browser holds a random 256-bit secret in an HttpOnly cookie (JavaScript can't read it,
 * so an XSS bug can't steal it). The database stores only SHA-256(secret), so a leaked
 * database backup can't be used to log in. Sessions expire after 7 days idle / 30 days total,
 * and the secret is replaced whenever privilege changes (sign-in, MFA), which defeats
 * session fixation.
 */
import type { NextFunction, Request, Response } from "express";
import { env } from "../env.js";
import { db } from "../lib/db.js";
import { randomId, sha256 } from "../lib/crypto.js";
import { HttpError, ipPrefix } from "../lib/http.js";
import { findUser, type UserRow } from "../lib/users.js";

export const COOKIE = env.secureCookies ? "__Host-tl_session" : "tl_session";
const IDLE_MS = 7 * 24 * 3600_000;
const ABSOLUTE_MS = 30 * 24 * 3600_000;
const STEP_UP_MS = 10 * 60_000;

export interface SessionRow {
  id: string;
  token_hash: string;
  user_id: string;
  mfa_ok: number;
  step_up_until: number;
  created_at: number;
  last_seen_at: number;
  expires_at: number;
  user_agent: string | null;
  ip_prefix: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      id?: string;
      session?: SessionRow;
      user?: UserRow;
    }
  }
}

function setCookie(res: Response, token: string) {
  res.cookie(COOKIE, token, {
    httpOnly: true,
    secure: env.secureCookies,
    sameSite: "lax", // sent on top-level navigation from OAuth redirects, never on cross-site POSTs
    path: "/",
    maxAge: ABSOLUTE_MS,
  });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(COOKIE, { httpOnly: true, secure: env.secureCookies, sameSite: "lax", path: "/" });
}

/** Start a fresh session (always a new secret). mfaOk = second factor done or not needed. */
export function createSession(req: Request, res: Response, userId: string, mfaOk: boolean): SessionRow {
  const token = randomId(32);
  const now = Date.now();
  const row: SessionRow = {
    id: randomId(12),
    token_hash: sha256(token),
    user_id: userId,
    mfa_ok: mfaOk ? 1 : 0,
    step_up_until: mfaOk ? now + STEP_UP_MS : 0, // you just proved who you are
    created_at: now,
    last_seen_at: now,
    expires_at: now + ABSOLUTE_MS,
    user_agent: (req.get("user-agent") ?? "").slice(0, 200) || null,
    ip_prefix: ipPrefix(req.ip),
  };
  // Replace any session this browser already had.
  const old = readToken(req);
  if (old) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(old));
  db.prepare(`INSERT INTO sessions (id, token_hash, user_id, mfa_ok, step_up_until, created_at, last_seen_at, expires_at, user_agent, ip_prefix)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(row.id, row.token_hash, row.user_id, row.mfa_ok, row.step_up_until, row.created_at, row.last_seen_at, row.expires_at, row.user_agent, row.ip_prefix);
  setCookie(res, token);
  return row;
}

/** Mark MFA done and rotate the secret. */
export function upgradeSession(req: Request, res: Response, s: SessionRow) {
  db.prepare("DELETE FROM sessions WHERE id = ?").run(s.id);
  return createSession(req, res, s.user_id, true);
}

export function grantStepUp(s: SessionRow) {
  db.prepare("UPDATE sessions SET step_up_until = ? WHERE id = ?").run(Date.now() + STEP_UP_MS, s.id);
}

function readToken(req: Request): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === COOKIE) {
      const v = decodeURIComponent(part.slice(i + 1).trim());
      return /^[A-Za-z0-9_-]{43}$/.test(v) ? v : null;
    }
  }
  return null;
}

/** Loads req.session and req.user if the cookie is valid. Never throws. */
export function loadSession(req: Request, _res: Response, next: NextFunction) {
  const token = readToken(req);
  if (!token) return next();
  const s = db.prepare("SELECT * FROM sessions WHERE token_hash = ?").get(sha256(token)) as SessionRow | undefined;
  const now = Date.now();
  if (!s || s.expires_at < now || s.last_seen_at + IDLE_MS < now) {
    if (s) db.prepare("DELETE FROM sessions WHERE id = ?").run(s.id);
    return next();
  }
  const user = findUser(s.user_id);
  if (!user) return next();
  if (now - s.last_seen_at > 60_000) db.prepare("UPDATE sessions SET last_seen_at = ? WHERE id = ?").run(now, s.id);
  req.session = s;
  req.user = user;
  next();
}

/** Signed in AND past MFA. Password accounts that haven't enrolled MFA yet are only allowed `allowUnenrolled` routes. */
export function requireAuth(opts: { allowUnenrolled?: boolean } = {}) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.session || !req.user) return next(new HttpError(401, "unauthenticated"));
    if (!req.session.mfa_ok) return next(new HttpError(401, "mfa_required"));
    const mustEnroll = !!req.user.password_hash && !req.user.totp_secret_enc;
    if (mustEnroll && !opts.allowUnenrolled) return next(new HttpError(403, "mfa_enrollment_required"));
    next();
  };
}

/** Sensitive actions (export, delete account, disable MFA) need a fresh proof of identity. */
export function requireStepUp(req: Request, _res: Response, next: NextFunction) {
  if (!req.session || req.session.step_up_until < Date.now()) return next(new HttpError(403, "step_up_required"));
  next();
}

export function deleteSession(id: string) {
  db.prepare("DELETE FROM sessions WHERE id = ?").run(id);
}

// Purge expired sessions and stale OIDC transactions every 10 minutes.
setInterval(() => {
  const now = Date.now();
  db.prepare("DELETE FROM sessions WHERE expires_at < ? OR last_seen_at < ?").run(now, now - IDLE_MS);
  db.prepare("DELETE FROM oidc_tx WHERE created_at < ?").run(now - 10 * 60_000);
}, 10 * 60_000).unref();
