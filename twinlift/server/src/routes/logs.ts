/**
 * Health logs: workouts, meals, sleep, wellness, bodyweight, injuries.
 * One generic implementation; each kind has its own validation schema.
 *
 * Authorisation rule (the most important line in this file): every query includes
 * `user_id = <the signed-in user>`. There is no way to address another user's log by id.
 */
import { Router } from "express";
import { z } from "zod";
import { BODY_AREAS, CARDIO_KINDS, EXERCISES, SUPPLEMENTS } from "../../../shared/types.js";
import type {
  BodyweightEntry, Injury, MealEntry, SleepEntry, WellnessEntry, Workout,
} from "../../../shared/types.js";
import { decryptJson, encryptJson, randomId } from "../lib/crypto.js";
import { db, nowIso } from "../lib/db.js";
import { HttpError, notFound, parse, zDate, zId } from "../lib/http.js";
import { bumpDataVersion } from "../lib/users.js";
import { assertOwnMedia } from "./media.js";

export const logsRouter = Router();

/* ---------------- Schemas ---------------- */

const zSet = z.strictObject({
  weightKg: z.number().min(0).max(700),
  reps: z.number().int().min(0).max(100),
  rpe: z.number().min(5).max(10).multipleOf(0.5).nullish(),
  isMaxAttempt: z.boolean().optional(),
  failed: z.boolean().optional(),
});
export const zExerciseEntry = z.strictObject({
  exercise: z.enum(EXERCISES),
  customName: z.string().trim().max(60).nullish(),
  sets: z.array(zSet).min(1).max(30),
});
const zCardio = z.strictObject({
  kind: z.enum(CARDIO_KINDS),
  minutes: z.number().min(1).max(600),
  avgHr: z.number().int().min(40).max(230).nullish(),
  distanceKm: z.number().min(0).max(300).nullish(),
});
const zNotes = z.string().trim().max(2000).nullish();

export const SCHEMAS = {
  workout: z.strictObject({ date: zDate, notes: zNotes, exercises: z.array(zExerciseEntry).max(30), cardio: z.array(zCardio).max(10) })
    .refine((w) => w.exercises.length + w.cardio.length > 0, "log at least one exercise or cardio entry"),
  meal: z.strictObject({
    date: zDate, name: z.string().trim().min(1).max(100),
    calories: z.number().min(0).max(10000), proteinG: z.number().min(0).max(600),
    carbsG: z.number().min(0).max(1500), fatG: z.number().min(0).max(600),
    alcoholDrinks: z.number().min(0).max(40), supplements: z.array(z.enum(SUPPLEMENTS)).max(12),
    photoId: zId.nullish(), source: z.enum(["manual", "ai"]),
  }),
  sleep: z.strictObject({ date: zDate, hours: z.number().min(0).max(20), quality: z.number().int().min(1).max(5) }),
  wellness: z.strictObject({ date: zDate, stress: z.number().int().min(1).max(5), soreness: z.number().int().min(1).max(5), steps: z.number().int().min(0).max(150000).nullish() }),
  bodyweight: z.strictObject({ date: zDate, kg: z.number().min(25).max(350) }),
  injury: z.strictObject({
    area: z.enum(BODY_AREAS), side: z.enum(["left", "right", "both", "na"]), severity: z.number().int().min(1).max(5),
    startDate: zDate, endDate: zDate.nullish(), notes: zNotes,
  }).refine((i) => !i.endDate || i.endDate >= i.startDate, "endDate must be on or after startDate"),
} as const;

export type LogKind = keyof typeof SCHEMAS;
const ONE_PER_DAY: LogKind[] = ["sleep", "wellness", "bodyweight"];
const ROUTES: Record<string, LogKind> = {
  workouts: "workout", meals: "meal", sleep: "sleep", wellness: "wellness", bodyweight: "bodyweight", injuries: "injury",
};

const ctx = (userId: string, kind: LogKind) => `logs:${kind}:${userId}`;
const dateOf = (kind: LogKind, data: Record<string, unknown>) => String(kind === "injury" ? data.startDate : data.date);

interface Row { id: string; date: string; data_enc: string; created_at: string }

/** Read logs of one kind for a user (used by the twin too). */
export function readLogs<T>(userId: string, kind: LogKind, from?: string, to?: string): T[] {
  const rows = db.prepare(
    `SELECT id, date, data_enc, created_at FROM logs WHERE user_id = ? AND kind = ? AND date >= ? AND date <= ? ORDER BY date, created_at`,
  ).all(userId, kind, from ?? "0000-00-00", to ?? "9999-99-99") as unknown as Row[];
  return rows.map((r) => ({ id: r.id, ...decryptJson<object>(r.data_enc, ctx(userId, kind)), createdAt: r.created_at }) as T);
}

/** Insert (or upsert for one-per-day kinds). Returns the stored item. */
export function writeLog(userId: string, kind: LogKind, data: Record<string, unknown>, id?: string) {
  const date = dateOf(kind, data);
  const enc = encryptJson(data, ctx(userId, kind));
  if (id) {
    const r = db.prepare("UPDATE logs SET date = ?, data_enc = ? WHERE id = ? AND user_id = ? AND kind = ?").run(date, enc, id, userId, kind);
    if (r.changes === 0) throw notFound();
  } else if (ONE_PER_DAY.includes(kind)) {
    const existing = db.prepare("SELECT id FROM logs WHERE user_id = ? AND kind = ? AND date = ?").get(userId, kind, date) as { id: string } | undefined;
    id = existing?.id ?? randomId();
    db.prepare(`INSERT INTO logs (id, user_id, kind, date, data_enc, created_at) VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET data_enc = excluded.data_enc`).run(id, userId, kind, date, enc, nowIso());
  } else {
    id = randomId();
    db.prepare("INSERT INTO logs (id, user_id, kind, date, data_enc, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(id, userId, kind, date, enc, nowIso());
  }
  bumpDataVersion(userId);
  const row = db.prepare("SELECT created_at FROM logs WHERE id = ?").get(id) as { created_at: string };
  return { id, ...data, createdAt: row.created_at };
}

/** Strip the createdAt field for kinds whose public type doesn't include it. */
function shape(kind: LogKind, item: Record<string, unknown>) {
  if (kind === "workout" || kind === "meal") return item;
  const { createdAt: _c, ...rest } = item;
  return rest;
}

const zRange = z.object({ from: zDate.optional(), to: zDate.optional() });

for (const [path, kind] of Object.entries(ROUTES)) {
  logsRouter.get(`/${path}`, (req, res) => {
    const q = parse(zRange, req.query);
    const items = readLogs<Record<string, unknown>>(req.user!.id, kind, q.from, q.to).map((i) => shape(kind, i));
    res.json(items.reverse()); // newest first
  });

  logsRouter.post(`/${path}`, (req, res) => {
    const data = parse(SCHEMAS[kind], req.body) as Record<string, unknown>;
    if (kind === "meal" && data.photoId) assertOwnMedia(req.user!.id, String(data.photoId));
    const countToday = db.prepare("SELECT COUNT(*) AS n FROM logs WHERE user_id = ? AND created_at >= ?")
      .get(req.user!.id, new Date(Date.now() - 86_400_000).toISOString()) as { n: number };
    if (countToday.n > 500) throw new HttpError(429, "too_many_entries_today");
    res.status(201).json(shape(kind, writeLog(req.user!.id, kind, data)));
  });

  logsRouter.put(`/${path}/:id`, (req, res) => {
    const id = parse(zId, req.params.id);
    const data = parse(SCHEMAS[kind], req.body) as Record<string, unknown>;
    if (kind === "meal" && data.photoId) assertOwnMedia(req.user!.id, String(data.photoId));
    res.json(shape(kind, writeLog(req.user!.id, kind, data, id)));
  });

  logsRouter.delete(`/${path}/:id`, (req, res) => {
    const id = parse(zId, req.params.id);
    const r = db.prepare("DELETE FROM logs WHERE id = ? AND user_id = ? AND kind = ?").run(id, req.user!.id, kind);
    if (r.changes === 0) throw notFound();
    bumpDataVersion(req.user!.id);
    res.json({ ok: true });
  });
}

/** Everything the twin needs for one user. */
export function loadTwinInputs(userId: string) {
  return {
    workouts: readLogs<Workout>(userId, "workout"),
    meals: readLogs<MealEntry>(userId, "meal"),
    sleep: readLogs<SleepEntry>(userId, "sleep"),
    wellness: readLogs<WellnessEntry>(userId, "wellness"),
    bodyweight: readLogs<BodyweightEntry>(userId, "bodyweight"),
    injuries: readLogs<Injury>(userId, "injury"),
  };
}
