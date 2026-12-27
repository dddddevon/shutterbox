/** /api/form : saved form-check analyses. The server re-runs the findings engine itself. */
import { Router } from "express";
import { z } from "zod";
import type { FormAnalysis, FormMetrics } from "../../../shared/types.js";
import { MAIN_LIFTS } from "../../../shared/types.js";
import { buildFormReport } from "../../../shared/form/index.js";
import { decrypt, decryptJson, encrypt, encryptJson, randomId } from "../lib/crypto.js";
import { db, nowIso } from "../lib/db.js";
import { HttpError, notFound, parse, zDate, zId } from "../lib/http.js";
import { assertRate } from "../lib/ratelimit.js";
import { findUser, profileOf } from "../lib/users.js";
import { aiEnabled, writeFormNarrative } from "../ai/claude.js";

export const formRouter = Router();

const num = z.number().finite();
const opt = num.nullable();
const zRep = z.strictObject({
  index: z.number().int().min(0).max(100),
  startSec: num.min(0), endSec: num.min(0), concentricSec: num.min(0), eccentricSec: opt,
  peakVelocity: num, meanVelocity: num, stickingPoint: opt, depth: opt, torsoAngleBottom: opt,
  torsoAngleGainEarly: opt, hipShoulderRiseRatio: opt, barDriftMax: opt, kneeValgus: opt,
  elbowFlare: opt, lockoutAsymmetrySec: opt, torsoShortening: opt,
});
const zMetrics = z.strictObject({
  lift: z.enum(MAIN_LIFTS),
  view: z.enum(["side", "front", "45deg", "unknown"]),
  fps: num.min(1).max(240),
  durationSec: num.min(0).max(600),
  trackingQuality: num.min(0).max(1),
  reps: z.array(zRep).max(50),
  velocityLoss: opt,
  estimatedRpe: opt,
});
const zInput = z.strictObject({
  date: zDate,
  lift: z.enum(MAIN_LIFTS),
  set: z.strictObject({
    weightKg: z.number().min(0).max(700), reps: z.number().int().min(0).max(100),
    rpe: z.number().min(5).max(10).nullish(), isMaxAttempt: z.boolean().optional(), failed: z.boolean().optional(),
  }).nullable(),
  metrics: zMetrics,
  report: z.unknown().optional(), // ignored: the server computes its own
});

const ctx = (userId: string) => `form:${userId}`;

interface Row { id: string; user_id: string; date: string; lift: string; data_enc: string; narrative_enc: string | null; created_at: string }

function toAnalysis(r: Row): FormAnalysis {
  const data = decryptJson<Omit<FormAnalysis, "id" | "createdAt" | "aiNarrative">>(r.data_enc, ctx(r.user_id));
  return { id: r.id, ...data, aiNarrative: r.narrative_enc ? decrypt(r.narrative_enc, ctx(r.user_id)) : null, createdAt: r.created_at };
}

function own(userId: string, id: string): Row {
  const r = db.prepare("SELECT * FROM form_analyses WHERE id = ? AND user_id = ?").get(id, userId) as Row | undefined;
  if (!r) throw notFound();
  return r;
}

formRouter.get("/", (req, res) => {
  const rows = db.prepare("SELECT * FROM form_analyses WHERE user_id = ? ORDER BY created_at DESC LIMIT 200").all(req.user!.id) as unknown as Row[];
  res.json(rows.map(toAnalysis));
});

formRouter.get("/:id", (req, res) => {
  res.json(toAnalysis(own(req.user!.id, parse(zId, req.params.id))));
});

formRouter.post("/", (req, res) => {
  const userId = req.user!.id;
  const body = parse(zInput, req.body);
  if (body.metrics.lift !== body.lift) throw new HttpError(400, "lift_mismatch");
  assertRate(`form:${userId}`, 60, 60 * 60_000);
  const profile = profileOf(findUser(userId)!);
  const report = buildFormReport(body.metrics as FormMetrics, profile.anthropometry);
  const data = { date: body.date, lift: body.lift, set: body.set, metrics: body.metrics, report };
  const id = randomId();
  db.prepare("INSERT INTO form_analyses (id, user_id, date, lift, data_enc, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(id, userId, body.date, body.lift, encryptJson(data, ctx(userId)), nowIso());
  res.status(201).json(toAnalysis(own(userId, id)));
});

formRouter.delete("/:id", (req, res) => {
  const r = db.prepare("DELETE FROM form_analyses WHERE id = ? AND user_id = ?").run(parse(zId, req.params.id), req.user!.id);
  if (r.changes === 0) throw notFound();
  res.json({ ok: true });
});

formRouter.post("/:id/narrative", async (req, res) => {
  const userId = req.user!.id;
  const row = own(userId, parse(zId, req.params.id));
  const user = findUser(userId)!;
  if (!aiEnabled()) throw new HttpError(503, "ai_not_configured");
  if (!profileOf(user).aiConsent) throw new HttpError(403, "ai_consent_required");
  const analysis = toAnalysis(row);
  const text = await writeFormNarrative(userId, analysis);
  db.prepare("UPDATE form_analyses SET narrative_enc = ? WHERE id = ?").run(encrypt(text, ctx(userId)), row.id);
  res.json(toAnalysis(own(userId, row.id)));
});
