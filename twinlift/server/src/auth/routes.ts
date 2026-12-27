/** /api/auth/* : sign-in, MFA, sessions. */
import { Router, type Request, type Response } from "express";
import express from "express";
import { z } from "zod";
import type { SessionInfo, SessionState } from "../../../shared/types.js";
import { env } from "../env.js";
import { audit } from "../lib/audit.js";
import { decrypt, dummyVerify, encrypt, hashPassword, randomId, safeEqual, sha256, verifyPassword } from "../lib/crypto.js";
import { db, nowIso, tx } from "../lib/db.js";
import { HttpError, parse } from "../lib/http.js";
import { assertRate, limitByIp } from "../lib/ratelimit.js";
import { newRecoveryCodes, newTotpSecret, otpauthUrl, verifyTotp } from "../lib/totp.js";
import { createUser, findUser, meOf, type UserRow } from "../lib/users.js";
import { buildAuthUrl, enabledProviders, exchangeCode, getProvider, pkcePair, safeNext } from "./oidc.js";
import {
  clearSessionCookie, createSession, deleteSession, grantStepUp, requireAuth, requireStepUp, upgradeSession,
} from "./session.js";
import { COMMON_PASSWORDS } from "./common-passwords.js";

export const authRouter = Router();

const totpCtx = (userId: string) => `users.totp:${userId}`;
const OIDC_COOKIE = env.secureCookies ? "__Host-tl_oidc" : "tl_oidc";
const LOCK_AFTER = 5;

function sessionState(req: Request): SessionState {
  if (!req.session || !req.user) return { state: "anonymous" };
  if (!req.session.mfa_ok) return { state: "mfa_required" };
  return { state: "authenticated", me: meOf(req.user) };
}

/** After the first factor: full session if no TOTP, otherwise a session that still needs the code. */
function startSession(req: Request, res: Response, user: UserRow) {
  const needsTotp = !!user.totp_secret_enc;
  createSession(req, res, user.id, !needsTotp);
}

authRouter.get("/session", (req, res) => {
  res.set("Cache-Control", "no-store").json(sessionState(req));
});

authRouter.get("/providers", (_req, res) => {
  res.json({ providers: enabledProviders(), password: true });
});

/* ------------------------- Password accounts ------------------------- */

const zEmail = z.string().trim().toLowerCase().email().max(254);
const zPassword = z.string().min(12, "at least 12 characters").max(128);

function checkPasswordStrength(password: string, email: string) {
  const lower = password.toLowerCase();
  const local = email.split("@")[0] ?? "";
  if (COMMON_PASSWORDS.has(lower)) throw new HttpError(400, "password_too_common");
  if (local.length >= 4 && lower.includes(local)) throw new HttpError(400, "password_contains_email");
  if (new Set(password).size < 5) throw new HttpError(400, "password_too_simple");
}

authRouter.post("/register", limitByIp("register", 5, 60 * 60_000), async (req, res) => {
  const body = parse(z.strictObject({ email: zEmail, password: zPassword, displayName: z.string().trim().min(1).max(60) }), req.body);
  checkPasswordStrength(body.password, body.email);
  const hash = await hashPassword(body.password);
  const exists = db.prepare("SELECT 1 FROM users WHERE email_lower = ?").get(body.email);
  if (exists) {
    // Don't reveal which emails have accounts. Same response shape as a failed login.
    audit(req, null, "register_duplicate");
    throw new HttpError(400, "registration_failed");
  }
  const user = createUser({ email: body.email, displayName: body.displayName, passwordHash: hash });
  audit(req, user.id, "register");
  // Signed in, but limited to MFA enrolment until a TOTP app is set up.
  createSession(req, res, user.id, true);
  res.status(201).json({ state: "authenticated", me: meOf(findUser(user.id)!) } satisfies SessionState);
});

authRouter.post("/login", limitByIp("login", 20, 15 * 60_000), async (req, res) => {
  const body = parse(z.strictObject({ email: zEmail, password: z.string().min(1).max(128) }), req.body);
  assertRate(`login-email:${sha256(body.email)}`, 10, 15 * 60_000);
  const user = db.prepare("SELECT * FROM users WHERE email_lower = ?").get(body.email) as UserRow | undefined;
  if (!user || !user.password_hash) {
    await dummyVerify(body.password); // same timing whether or not the account exists
    audit(req, null, "login_failed_unknown");
    throw new HttpError(401, "invalid_credentials");
  }
  if (user.locked_until > Date.now()) {
    await dummyVerify(body.password);
    throw new HttpError(429, "account_temporarily_locked");
  }
  if (!(await verifyPassword(body.password, user.password_hash))) {
    const fails = user.failed_logins + 1;
    // Exponential lockout after 5 failures: 1, 2, 4 ... up to 60 minutes.
    const lock = fails >= LOCK_AFTER ? Date.now() + Math.min(60, 2 ** (fails - LOCK_AFTER)) * 60_000 : 0;
    db.prepare("UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?").run(fails, lock, user.id);
    audit(req, user.id, "login_failed");
    throw new HttpError(401, "invalid_credentials");
  }
  db.prepare("UPDATE users SET failed_logins = 0, locked_until = 0 WHERE id = ?").run(user.id);
  startSession(req, res, user);
  audit(req, user.id, user.totp_secret_enc ? "login_password_ok_mfa_pending" : "login");
  const fresh = findUser(user.id)!;
  res.json(user.totp_secret_enc ? { state: "mfa_required" } : { state: "authenticated", me: meOf(fresh) });
});

authRouter.post("/password", requireAuth(), requireStepUp, async (req, res) => {
  const body = parse(z.strictObject({ current: z.string().max(128), next: zPassword }), req.body);
  const user = req.user!;
  if (!user.password_hash || !(await verifyPassword(body.current, user.password_hash))) throw new HttpError(400, "invalid_credentials");
  checkPasswordStrength(body.next, user.email ?? "");
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(await hashPassword(body.next), user.id);
  // Sign out every other device.
  db.prepare("DELETE FROM sessions WHERE user_id = ? AND id != ?").run(user.id, req.session!.id);
  audit(req, user.id, "password_changed");
  res.json({ ok: true });
});

/* ------------------------- OpenID Connect ------------------------- */

authRouter.get("/oidc/:provider/start", limitByIp("oidc", 30, 15 * 60_000), (req, res) => {
  const p = getProvider(String(req.params.provider));
  const state = randomId(32);
  const nonce = randomId(32);
  const browser = randomId(32);
  const { verifier, challenge } = pkcePair();
  const link = req.query.link === "1" && req.session?.mfa_ok ? req.user!.id : null;
  db.prepare(`INSERT INTO oidc_tx (state_hash, provider, nonce, code_verifier, next_path, browser_hash, link_user_id, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(sha256(state), p.id, nonce, verifier, safeNext(req.query.next), sha256(browser), link, Date.now());
  res.cookie(OIDC_COOKIE, browser, {
    httpOnly: true,
    secure: env.secureCookies,
    // Apple returns with a cross-site POST, which only carries SameSite=None cookies.
    sameSite: p.formPost && env.secureCookies ? "none" : "lax",
    path: "/",
    maxAge: 10 * 60_000,
  });
  res.redirect(302, buildAuthUrl(p, state, nonce, challenge, req.query.reauth === "1"));
});

async function oidcCallback(req: Request, res: Response) {
  const p = getProvider(String(req.params.provider));
  const params = (req.method === "POST" ? req.body : req.query) as Record<string, unknown>;
  const fail = (reason: string) => {
    audit(req, null, "oidc_failed", `${p.id}:${reason}`);
    res.redirect(302, `/login?error=${encodeURIComponent(reason)}`);
  };
  if (typeof params.error === "string") return fail("provider_denied");
  if (typeof params.state !== "string" || typeof params.code !== "string") return fail("bad_response");

  const txRow = db.prepare("SELECT * FROM oidc_tx WHERE state_hash = ?").get(sha256(params.state)) as
    | { provider: string; nonce: string; code_verifier: string; next_path: string; browser_hash: string; link_user_id: string | null; created_at: number }
    | undefined;
  db.prepare("DELETE FROM oidc_tx WHERE state_hash = ?").run(sha256(params.state)); // single use
  const browser = readCookie(req, OIDC_COOKIE);
  res.clearCookie(OIDC_COOKIE, { path: "/" });
  if (!txRow || txRow.provider !== p.id || Date.now() - txRow.created_at > 10 * 60_000) return fail("expired");
  if (!browser || !safeEqual(sha256(browser), txRow.browser_hash)) return fail("browser_mismatch");

  let identity;
  try {
    identity = await exchangeCode(p, params.code, txRow.code_verifier, txRow.nonce);
  } catch {
    return fail("verification_failed");
  }

  const existing = db.prepare("SELECT user_id FROM identities WHERE provider = ? AND subject = ?").get(p.id, identity.subject) as { user_id: string } | undefined;

  // Linking a new provider to the signed-in account.
  if (txRow.link_user_id) {
    if (existing && existing.user_id !== txRow.link_user_id) return fail("already_linked_elsewhere");
    if (!existing) {
      db.prepare("INSERT INTO identities (provider, subject, user_id, email, created_at) VALUES (?, ?, ?, ?, ?)")
        .run(p.id, identity.subject, txRow.link_user_id, identity.email, nowIso());
      audit(req, txRow.link_user_id, "identity_linked", p.id);
    }
    return res.redirect(302, "/settings");
  }

  let user: UserRow;
  if (existing) {
    user = findUser(existing.user_id)!;
  } else {
    user = tx(() => {
      const u = createUser({ email: identity.emailVerified ? identity.email : null, displayName: identity.name ?? identity.email?.split("@")[0] ?? "Lifter" });
      db.prepare("INSERT INTO identities (provider, subject, user_id, email, created_at) VALUES (?, ?, ?, ?, ?)")
        .run(p.id, identity.subject, u.id, identity.email, nowIso());
      return u;
    });
    audit(req, user.id, "register_oidc", p.id);
  }
  startSession(req, res, user);
  audit(req, user.id, user.totp_secret_enc ? "login_oidc_mfa_pending" : "login_oidc", p.id);
  res.redirect(302, user.totp_secret_enc ? `/mfa?next=${encodeURIComponent(txRow.next_path)}` : txRow.next_path);
}

function readCookie(req: Request, name: string): string | null {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

authRouter.get("/oidc/:provider/callback", oidcCallback);
// Apple uses form_post. This route is exempt from the CSRF header check (see app.ts);
// it is protected by the single-use state + browser-binding cookie instead.
authRouter.post("/oidc/:provider/callback", express.urlencoded({ extended: false, limit: "20kb" }), oidcCallback);

/* ------------------------- MFA (TOTP + recovery codes) ------------------------- */

/** Check a TOTP or recovery code for a user. Consumes recovery codes and blocks code replay. */
function checkSecondFactor(user: UserRow, code: string): boolean {
  const clean = code.trim().toLowerCase().replace(/\s/g, "");
  if (/^\d{6}$/.test(clean) && user.totp_secret_enc) {
    const secret = decrypt(user.totp_secret_enc, totpCtx(user.id));
    const counter = verifyTotp(secret, clean, user.totp_last_counter);
    if (counter == null) return false;
    db.prepare("UPDATE users SET totp_last_counter = ? WHERE id = ?").run(counter, user.id);
    return true;
  }
  if (/^[a-z0-9]{4}-?[a-z0-9]{4}-?[a-z0-9]{4}$/.test(clean)) {
    const normalized = clean.replace(/-/g, "").replace(/(.{4})(.{4})(.{4})/, "$1-$2-$3");
    const hashes = JSON.parse(user.recovery_json) as string[];
    const h = sha256(normalized);
    const idx = hashes.findIndex((x) => safeEqual(x, h));
    if (idx < 0) return false;
    hashes.splice(idx, 1);
    db.prepare("UPDATE users SET recovery_json = ? WHERE id = ?").run(JSON.stringify(hashes), user.id);
    return true;
  }
  return false;
}

const zCode = z.strictObject({ code: z.string().trim().min(6).max(20) });

authRouter.post("/mfa/verify", limitByIp("mfa", 20, 15 * 60_000), (req, res) => {
  if (!req.session || !req.user) throw new HttpError(401, "unauthenticated");
  const { code } = parse(zCode, req.body);
  assertRate(`mfa-user:${req.user.id}`, 8, 15 * 60_000);
  if (!checkSecondFactor(req.user, code)) {
    audit(req, req.user.id, "mfa_failed");
    throw new HttpError(401, "invalid_code");
  }
  upgradeSession(req, res, req.session);
  audit(req, req.user.id, "mfa_ok");
  res.json({ state: "authenticated", me: meOf(findUser(req.user.id)!) } satisfies SessionState);
});

authRouter.post("/mfa/totp/setup", requireAuth({ allowUnenrolled: true }), (req, res) => {
  const user = req.user!;
  if (user.totp_secret_enc) throw new HttpError(409, "totp_already_enabled");
  const secret = newTotpSecret();
  db.prepare("UPDATE users SET totp_pending_enc = ? WHERE id = ?").run(encrypt(secret, totpCtx(user.id)), user.id);
  res.set("Cache-Control", "no-store").json({ secret, otpauthUrl: otpauthUrl(secret, user.email ?? user.handle) });
});

function issueRecoveryCodes(userId: string): string[] {
  const codes = newRecoveryCodes();
  db.prepare("UPDATE users SET recovery_json = ? WHERE id = ?").run(JSON.stringify(codes.map(sha256)), userId);
  return codes;
}

authRouter.post("/mfa/totp/confirm", requireAuth({ allowUnenrolled: true }), (req, res) => {
  const { code } = parse(zCode, req.body);
  const user = req.user!;
  assertRate(`mfa-setup:${user.id}`, 10, 15 * 60_000);
  if (!user.totp_pending_enc) throw new HttpError(400, "no_pending_setup");
  const secret = decrypt(user.totp_pending_enc, totpCtx(user.id));
  const counter = verifyTotp(secret, code, null);
  if (counter == null) throw new HttpError(400, "invalid_code");
  db.prepare("UPDATE users SET totp_secret_enc = totp_pending_enc, totp_pending_enc = NULL, totp_last_counter = ? WHERE id = ?").run(counter, user.id);
  const codes = issueRecoveryCodes(user.id);
  // Other devices must now pass MFA too.
  db.prepare("DELETE FROM sessions WHERE user_id = ? AND id != ?").run(user.id, req.session!.id);
  audit(req, user.id, "mfa_enabled");
  res.set("Cache-Control", "no-store").json({ recoveryCodes: codes });
});

authRouter.post("/mfa/totp/disable", requireAuth(), (req, res) => {
  const { code } = parse(zCode, req.body);
  const user = req.user!;
  if (user.password_hash) throw new HttpError(400, "mfa_required_for_password_accounts");
  if (!user.totp_secret_enc) throw new HttpError(400, "totp_not_enabled");
  if (!checkSecondFactor(user, code)) throw new HttpError(401, "invalid_code");
  db.prepare("UPDATE users SET totp_secret_enc = NULL, totp_last_counter = NULL, recovery_json = '[]' WHERE id = ?").run(user.id);
  audit(req, user.id, "mfa_disabled");
  res.json({ ok: true });
});

authRouter.post("/mfa/recovery/regenerate", requireAuth(), (req, res) => {
  const { code } = parse(zCode, req.body);
  const user = req.user!;
  if (!user.totp_secret_enc) throw new HttpError(400, "totp_not_enabled");
  if (!checkSecondFactor(user, code)) throw new HttpError(401, "invalid_code");
  audit(req, user.id, "recovery_regenerated");
  res.set("Cache-Control", "no-store").json({ recoveryCodes: issueRecoveryCodes(user.id) });
});

/**
 * Step-up: re-prove identity before sensitive actions. With TOTP: send a code.
 * Without TOTP (Google/Microsoft/Apple accounts): the client re-runs the provider sign-in with
 * reauth=1, which creates a fresh session that counts as stepped-up for 10 minutes.
 */
authRouter.post("/step-up", requireAuth(), limitByIp("stepup", 20, 15 * 60_000), (req, res) => {
  const user = req.user!;
  if (!user.totp_secret_enc) {
    const provider = (db.prepare("SELECT provider FROM identities WHERE user_id = ? LIMIT 1").get(user.id) as { provider: string } | undefined)?.provider;
    res.status(409).json({ error: "reauth_required", reauthUrl: provider ? `/api/auth/oidc/${provider}/start?reauth=1&next=/settings` : null });
    return;
  }
  const { code } = parse(zCode, req.body);
  assertRate(`stepup-user:${user.id}`, 8, 15 * 60_000);
  if (!checkSecondFactor(user, code)) throw new HttpError(401, "invalid_code");
  grantStepUp(req.session!);
  res.json({ ok: true });
});

/* ------------------------- Sessions ------------------------- */

authRouter.post("/logout", (req, res) => {
  if (req.session) {
    deleteSession(req.session.id);
    audit(req, req.session.user_id, "logout");
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

authRouter.get("/sessions", requireAuth({ allowUnenrolled: true }), (req, res) => {
  const rows = db.prepare("SELECT * FROM sessions WHERE user_id = ? ORDER BY last_seen_at DESC").all(req.user!.id) as {
    id: string; created_at: number; last_seen_at: number; user_agent: string | null; ip_prefix: string | null;
  }[];
  const out: SessionInfo[] = rows.map((r) => ({
    id: r.id, current: r.id === req.session!.id, createdAt: new Date(r.created_at).toISOString(),
    lastSeenAt: new Date(r.last_seen_at).toISOString(), userAgent: r.user_agent, ipPrefix: r.ip_prefix,
  }));
  res.json(out);
});

authRouter.delete("/sessions/:id", requireAuth({ allowUnenrolled: true }), (req, res) => {
  // Scoped to the current user: you can't end someone else's session by guessing its id.
  db.prepare("DELETE FROM sessions WHERE id = ? AND user_id = ?").run(String(req.params.id), req.user!.id);
  audit(req, req.user!.id, "session_revoked");
  res.json({ ok: true });
});

authRouter.post("/sessions/revoke-others", requireAuth({ allowUnenrolled: true }), (req, res) => {
  db.prepare("DELETE FROM sessions WHERE user_id = ? AND id != ?").run(req.user!.id, req.session!.id);
  audit(req, req.user!.id, "sessions_revoked_others");
  res.json({ ok: true });
});
