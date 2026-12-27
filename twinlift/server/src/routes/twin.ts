/** /api/twin : the digital twin's estimates, calibration and what-if simulations. */
import { Router, type Request } from "express";
import { z } from "zod";
import type { MainLift } from "../../../shared/types.js";
import { MAIN_LIFTS } from "../../../shared/types.js";
import { buildTwin, calibrationMessage, predictOn, simulateScenario, type ParamsProvider } from "../twin/build.js";
import { addDays, dayNum, todayUtc } from "../twin/dates.js";
import type { FitResult } from "../twin/fit.js";
import { e1rmOf, rirOf } from "../twin/rep-curve.js";
import { db } from "../lib/db.js";
import { HttpError, parse, zDate } from "../lib/http.js";
import { assertRate } from "../lib/ratelimit.js";
import { findUser, profileOf } from "../lib/users.js";
import { loadTwinInputs, writeLog, zExerciseEntry } from "./logs.js";

export const twinRouter = Router();

/**
 * "Today" is the user's local date, sent by the app. We accept it only within a day of the
 * server's UTC date (time zones span about ±14 h), so nobody can ask for odd dates.
 */
function todayFor(req: Request): string {
  const t = typeof req.query.today === "string" ? req.query.today : (req.body?.today as string | undefined);
  const server = todayUtc();
  if (t && /^\d{4}-\d{2}-\d{2}$/.test(t) && Math.abs(dayNum(t) - dayNum(server)) <= 1) return t;
  return server;
}

function dataFor(userId: string) {
  const user = findUser(userId)!;
  return { user, data: { profile: profileOf(user), ...loadTwinInputs(userId) } };
}

/** Re-use fitted parameters until the user's data changes (fitting is the slow part). */
function cachedParams(userId: string, dataVersion: number): ParamsProvider {
  return (lift: MainLift, compute: () => FitResult) => {
    const row = db.prepare("SELECT data_version, params_json FROM twin_params WHERE user_id = ? AND lift = ?").get(userId, lift) as { data_version: number; params_json: string } | undefined;
    if (row && row.data_version === dataVersion) return JSON.parse(row.params_json) as FitResult;
    const fit = compute();
    db.prepare(`INSERT INTO twin_params (user_id, lift, data_version, params_json) VALUES (?, ?, ?, ?)
                ON CONFLICT(user_id, lift) DO UPDATE SET data_version = excluded.data_version, params_json = excluded.params_json`)
      .run(userId, lift, dataVersion, JSON.stringify(fit));
    return fit;
  };
}

twinRouter.get("/", (req, res) => {
  const q = parse(z.object({
    days: z.coerce.number().int().min(14).max(730).default(120),
    forecast: z.coerce.number().int().min(0).max(60).default(21),
    today: zDate.optional(),
  }), req.query);
  const { user, data } = dataFor(req.user!.id);
  const twin = buildTwin(data, {
    today: todayFor(req), historyDays: q.days, forecastDays: q.forecast,
    paramsProvider: cachedParams(user.id, user.data_version),
  });
  res.set("Cache-Control", "no-store").json(twin);
});

twinRouter.post("/calibrate", (req, res) => {
  const body = parse(z.strictObject({
    lift: z.enum(MAIN_LIFTS),
    date: zDate,
    weightKg: z.number().min(1).max(700),
    reps: z.number().int().min(1).max(15),
    rpe: z.number().min(5).max(10).multipleOf(0.5).nullish(),
    today: zDate.optional(),
  }), req.body);
  const userId = req.user!.id;
  assertRate(`calibrate:${userId}`, 30, 60 * 60_000);
  const today = todayFor(req);
  if (body.date > today) throw new HttpError(400, "date_in_future");
  if (dayNum(body.date) < dayNum(today) - 60) throw new HttpError(400, "date_too_old");

  const before = predictOn(dataFor(userId).data, body.date, body.lift, today, true);
  const set = { weightKg: body.weightKg, reps: body.reps, rpe: body.rpe ?? (body.reps === 1 ? 10 : null), isMaxAttempt: true };
  writeLog(userId, "workout", { date: body.date, notes: "Calibration (logged from 'I actually lifted')", exercises: [{ exercise: body.lift, sets: [set] }], cardio: [] });
  const after = predictOn(dataFor(userId).data, body.date, body.lift, today);
  const observed = e1rmOf(set.weightKg, set.reps, rirOf(set), after.params.repConstant);
  res.json(calibrationMessage(body.lift, body.weightKg, body.reps, before, after, observed));
});

twinRouter.post("/simulate", (req, res) => {
  const today = todayFor(req);
  const body = parse(z.strictObject({
    lift: z.enum(MAIN_LIFTS),
    targetDate: zDate,
    today: zDate.optional(),
    days: z.array(z.strictObject({
      date: zDate,
      sleepHours: z.number().min(0).max(20).optional(),
      alcoholDrinks: z.number().min(0).max(40).optional(),
      proteinG: z.number().min(0).max(600).optional(),
      calories: z.number().min(0).max(10000).optional(),
      stress: z.number().int().min(1).max(5).optional(),
      exercises: z.array(zExerciseEntry).max(20).optional(),
    })).max(60),
  }), req.body);
  if (body.targetDate <= today || body.targetDate > addDays(today, 60)) throw new HttpError(400, "target_date_must_be_within_60_days");
  const { user, data } = dataFor(req.user!.id);
  res.json(simulateScenario(data, { lift: body.lift, targetDate: body.targetDate, days: body.days }, today, cachedParams(user.id, user.data_version)));
});
