/** /api/me : profile, data export and account deletion. */
import { Router } from "express";
import { z } from "zod";
import { db } from "../lib/db.js";
import { audit } from "../lib/audit.js";
import { HttpError, parse, zId } from "../lib/http.js";
import { findUser, meOf, profileOf, saveProfile } from "../lib/users.js";
import { requireAuth, requireStepUp, clearSessionCookie } from "../auth/session.js";
import { assertOwnMedia, deleteAllMedia } from "./media.js";
import { readLogs } from "./logs.js";
import type { Profile } from "../../../shared/types.js";

export const meRouter = Router();

const zProfileUpdate = z.strictObject({
  displayName: z.string().trim().min(1).max(60).optional(),
  handle: z.string().regex(/^[a-z0-9_]{3,20}$/, "3-20 characters: a-z, 0-9, _").optional(),
  bio: z.string().trim().max(300).nullish(),
  sex: z.enum(["male", "female", "intersex", "prefer_not"]).nullish(),
  birthYear: z.number().int().min(1900).max(new Date().getFullYear() - 10).nullish(),
  heightCm: z.number().min(100).max(250).nullish(),
  bodyweightKg: z.number().min(25).max(350).nullish(),
  trainingAgeYears: z.number().min(0).max(80).nullish(),
  conditions: z.string().trim().max(2000).nullish(),
  units: z.enum(["kg", "lb"]).optional(),
  defaultVisibility: z.enum(["private", "followers", "public"]).optional(),
  profilePublic: z.boolean().optional(),
  aiConsent: z.boolean().optional(),
  avatarId: zId.nullish(),
  bodyPhotoId: zId.nullish(),
  anthropometry: z.strictObject({
    torsoToFemur: z.number().min(0).max(5).nullable(),
    armToTorso: z.number().min(0).max(5).nullable(),
    femurToTibia: z.number().min(0).max(5).nullable(),
    notes: z.array(z.string().max(300)).max(10),
  }).nullish(),
});

meRouter.get("/", requireAuth({ allowUnenrolled: true }), (req, res) => {
  res.set("Cache-Control", "no-store").json(meOf(req.user!));
});

meRouter.patch("/profile", requireAuth(), (req, res) => {
  const body = parse(zProfileUpdate, req.body);
  const user = req.user!;
  const current = profileOf(user);
  if (body.handle && body.handle !== user.handle) {
    if (db.prepare("SELECT 1 FROM users WHERE handle = ? AND id != ?").get(body.handle, user.id)) throw new HttpError(409, "handle_taken");
  }
  for (const key of ["avatarId", "bodyPhotoId"] as const) {
    const v = body[key];
    if (v) assertOwnMedia(user.id, v);
  }
  const next: Profile = { ...current };
  for (const [k, v] of Object.entries(body)) {
    if (v === undefined) continue;
    if (k === "anthropometry") next.anthropometry = v ? { ...(v as object), measuredAt: new Date().toISOString() } as Profile["anthropometry"] : null;
    else (next as unknown as Record<string, unknown>)[k] = v;
  }
  saveProfile(user.id, next);
  db.prepare("UPDATE users SET data_version = data_version + 1 WHERE id = ?").run(user.id);
  if (body.aiConsent !== undefined && body.aiConsent !== current.aiConsent) audit(req, user.id, body.aiConsent ? "ai_consent_on" : "ai_consent_off");
  res.json(meOf(findUser(user.id)!));
});

/** Everything we hold about you, decrypted, as one JSON file. */
meRouter.get("/export", requireAuth(), requireStepUp, (req, res) => {
  const u = req.user!;
  const kinds = ["workout", "meal", "sleep", "wellness", "bodyweight", "injury"] as const;
  const logs = Object.fromEntries(kinds.map((k) => [k, readLogs(u.id, k)]));
  const posts = db.prepare("SELECT id, kind, caption, media_id, chart_json, pr_json, visibility, created_at FROM posts WHERE author_id = ?").all(u.id);
  const comments = db.prepare("SELECT id, post_id, body, created_at FROM comments WHERE author_id = ?").all(u.id);
  const following = db.prepare("SELECT u.handle, f.status FROM follows f JOIN users u ON u.id = f.followee_id WHERE f.follower_id = ?").all(u.id);
  const media = db.prepare("SELECT id, kind, mime, bytes, created_at FROM media WHERE owner_id = ?").all(u.id);
  const audits = db.prepare("SELECT event, ip_prefix, at FROM audit_log WHERE user_id = ? ORDER BY at DESC LIMIT 1000").all(u.id);
  audit(req, u.id, "data_export");
  res.set({ "Content-Disposition": 'attachment; filename="twinlift-export.json"', "Cache-Control": "no-store" })
    .json({ exportedAt: new Date().toISOString(), account: meOf(u), logs, posts, comments, following, media, securityLog: audits });
});

meRouter.delete("/", requireAuth(), requireStepUp, async (req, res) => {
  parse(z.strictObject({ confirm: z.literal("DELETE") }), req.body);
  const u = req.user!;
  await deleteAllMedia(u.id);
  db.prepare("DELETE FROM users WHERE id = ?").run(u.id); // cascades to every table
  audit(req, null, "account_deleted");
  clearSessionCookie(res);
  res.json({ ok: true });
});
