/**
 * Turns raw logs into what the dashboard shows: the TwinResponse, what-if simulations, and
 * calibration results. All numbers are kg.
 */
import type {
  CalibrationResult, CapacityRow, FactorContribution, ISODate, LiftTwin, MainLift, ScenarioDay,
  SessionPlan, SimulationInput, SimulationResult, TwinAlert, TwinPoint, TwinResponse,
} from "../../../shared/types.js";
import { MAIN_LIFTS } from "../../../shared/types.js";
import { addDays, dayNum, isoOf } from "./dates.js";
import { PRIORS, round1, simulateLift, toTwinParams, type Params, type SimResult } from "./engine.js";
import { fitParams, type FitResult } from "./fit.js";
import { buildDays, type Day, type Neutralize, type TwinData } from "./lifestyle.js";
import { weightFor } from "./rep-curve.js";
import { conditionAlerts } from "./safety.js";

export const DISCLAIMER =
  "TwinLift's numbers are statistical estimates from your own logs, not medical advice or a " +
  "guarantee. Stop and get checked if something hurts. Talk to a doctor before max attempts " +
  "if you have a heart, blood-pressure, eye or other medical condition.";

const MAX_HISTORY_DAYS = 730;

/** Cache of fitted parameters, supplied by the caller (keyed by data version there). */
export type ParamsProvider = (lift: MainLift, compute: () => FitResult) => FitResult;
const noCache: ParamsProvider = (_l, compute) => compute();

interface Habits {
  sleepHours?: number;
  sleepQuality?: number;
  proteinG?: number;
  calories?: number;
  alcoholPerDay: number;
  stress?: number;
  creatine: boolean;
}

/** Your averages over the last 14 days: what the forecast assumes you keep doing. */
function habitsOf(days: Day[]): Habits {
  const recent = days.slice(-14);
  const avg = (vals: (number | undefined)[]) => {
    const v = vals.filter((x): x is number => x != null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : undefined;
  };
  return {
    sleepHours: avg(recent.map((d) => d.sleepHours)),
    sleepQuality: avg(recent.map((d) => d.sleepQuality)),
    proteinG: avg(recent.map((d) => d.proteinG)),
    calories: avg(recent.map((d) => d.calories)),
    alcoholPerDay: recent.reduce((a, d) => a + d.alcoholDrinks, 0) / Math.max(1, recent.length),
    stress: avg(recent.map((d) => d.stress)),
    creatine: recent.filter((d) => d.creatine).length >= recent.length / 2,
  };
}

/** Future days filled with your habits and no training. */
function futureDays(last: Day, count: number, habits: Habits): Day[] {
  const out: Day[] = [];
  for (let i = 1; i <= count; i++) {
    out.push({
      day: last.day + i,
      exercises: [],
      cardio: [],
      sleepHours: habits.sleepHours,
      sleepQuality: habits.sleepQuality,
      proteinG: habits.proteinG,
      calories: habits.calories,
      alcoholDrinks: habits.alcoholPerDay,
      caffeine: false,
      creatine: habits.creatine,
      stress: habits.stress,
      soreness: undefined,
      bodyweightKg: last.bodyweightKg,
      age: last.age,
      injuryLoad: { ...last.injuryLoad },
    });
  }
  return out;
}

function firstDayOf(data: TwinData, today: number, historyDays: number): number {
  let first = today - historyDays;
  const dates = [
    ...data.workouts.map((w) => w.date), ...data.meals.map((m) => m.date),
    ...data.sleep.map((s) => s.date), ...data.bodyweight.map((b) => b.date),
  ];
  for (const d of dates) first = Math.min(first, dayNum(d));
  return Math.max(first, today - MAX_HISTORY_DAYS);
}

function toPoint(s: SimResult["states"][number], todayNum: number): TwinPoint {
  return {
    date: isoOf(s.day),
    e1rm: round1(s.e1rm),
    low: round1(s.e1rm - 1.96 * s.sd),
    high: round1(s.e1rm + 1.96 * s.sd),
    capacity: round1(s.capacity),
    fatigue: Math.round(s.F * 1000) / 1000,
    readiness: Math.round(Math.min(100, Math.max(0, 100 * (1 - s.F) * Math.min(1, s.A)))),
    forecast: s.day > todayNum,
  };
}

export function capacityTable(oneRm: number, repConstant: number): CapacityRow[] {
  const rows: CapacityRow[] = [];
  for (let reps = 1; reps <= 10; reps++) {
    const w = (rir: number) => round1(weightFor(oneRm, reps, rir, repConstant));
    rows.push({ reps, rpe10: w(0), rpe9: w(1), rpe8: w(2), rpe7: w(3) });
  }
  return rows;
}

const plate = (kg: number) => Math.round(kg / 2.5) * 2.5;

export function sessionPlan(oneRm: number, readiness: number, fatigue: number, repConstant: number): SessionPlan {
  const fresh = readiness >= 92;
  const tired = readiness < 82;
  const topRpe = tired ? 7 : 8;
  const topReps = 3;
  const top = plate(weightFor(oneRm, topReps, 10 - topRpe, repConstant));
  const backReps = 5;
  const backRpe = tired ? 6.5 : 7;
  const back = plate(weightFor(oneRm, backReps, 10 - backRpe, repConstant));
  const hardSetBudget = Math.max(2, Math.min(8, Math.round(7 * (1 - 3 * fatigue) * (readiness / 100))));
  const backSets = Math.max(1, hardSetBudget - 1);
  const note = tired
    ? "You're carrying fatigue. Keep the top set easy, cut volume, and prioritise sleep and protein tonight."
    : fresh
      ? "You're well recovered. A good day for a heavy top set; leave 2 reps in the tank."
      : "Normal day. Work at the planned effort and stop the back-offs if bar speed drops a lot.";
  return {
    topSet: { weightKg: top, reps: topReps, rpe: topRpe },
    backoff: { weightKg: back, reps: backReps, sets: backSets, rpe: backRpe },
    hardSetBudget,
    note,
  };
}

const FACTOR_TEXT: Record<FactorContribution["factor"], [string, string]> = {
  sleep: ["Good sleep is speeding up your recovery.", "Short or poor sleep is slowing your recovery."],
  protein: ["Your protein intake is supporting recovery.", "Protein below ~1.6 g/kg is slowing repair."],
  calories: ["Eating at or above maintenance is helping.", "An energy deficit is slowing recovery."],
  alcohol: ["", "Recent drinking slowed recovery (alcohol blunts muscle repair for 24-48 h)."],
  stress: ["Low stress is helping recovery.", "High stress is slowing recovery."],
  soreness: ["", "Reported soreness suggests some leftover fatigue."],
  injury: ["", "An active injury is limiting this lift. Train around it and get it checked if it persists."],
  creatine: ["Consistent creatine use adds a little strength.", ""],
  training_fatigue: ["", "Fatigue from your recent sessions that hasn't cleared yet."],
  age: ["", "Recovery slows slightly with age, so fatigue lingers a bit longer."],
};

function factorsFor(
  lift: MainLift, data: TwinData, days: Day[], todayIdx: number, params: Params, actual: SimResult,
): FactorContribution[] {
  const pastDays = days.slice(0, todayIdx + 1);
  const fixedB = actual.states.slice(0, todayIdx + 1).map((s) => s.B);
  const today = actual.states[todayIdx]!;
  const out: FactorContribution[] = [];
  const flags: (keyof Neutralize)[] = ["sleep", "protein", "calories", "alcohol", "stress", "soreness", "injury", "creatine", "age"];
  for (const f of flags) {
    const cf = simulateLift({ lift, profile: data.profile, days: pastDays, params, fixedB, neutral: { [f]: true } });
    const delta = round1(today.e1rm - cf.states[todayIdx]!.e1rm);
    if (Math.abs(delta) < 0.3) continue;
    const [pos, neg] = FACTOR_TEXT[f];
    out.push({ factor: f, deltaKg: delta, explanation: (delta > 0 ? pos : neg) || (delta > 0 ? "Helping." : "Holding you back.") });
  }
  const fatigueCost = round1(-today.capacity * today.F * today.A);
  if (Math.abs(fatigueCost) >= 0.3) {
    out.push({ factor: "training_fatigue", deltaKg: fatigueCost, explanation: FACTOR_TEXT.training_fatigue[1] });
  }
  return out.sort((a, b) => Math.abs(b.deltaKg) - Math.abs(a.deltaKg));
}

interface Prepared {
  days: Day[];
  todayIdx: number;
  todayNum: number;
  habits: Habits;
}

function prepare(data: TwinData, today: ISODate, historyDays: number, forecastDays: number): Prepared {
  const todayNum = dayNum(today);
  const first = firstDayOf(data, todayNum, historyDays);
  const past = buildDays(data, first, todayNum);
  const habits = habitsOf(past);
  const days = [...past, ...futureDays(past[past.length - 1]!, forecastDays, habits)];
  return { days, todayIdx: past.length - 1, todayNum, habits };
}

export interface BuildOptions {
  today: ISODate;
  historyDays?: number;
  forecastDays?: number;
  paramsProvider?: ParamsProvider;
}

export function buildTwin(data: TwinData, opts: BuildOptions): TwinResponse {
  const historyDays = opts.historyDays ?? 120;
  const forecastDays = opts.forecastDays ?? 21;
  const provider = opts.paramsProvider ?? noCache;
  const { days, todayIdx, todayNum } = prepare(data, opts.today, historyDays, forecastDays);
  const windowStart = todayNum - historyDays;

  const lifts: LiftTwin[] = MAIN_LIFTS.map((lift) => {
    const fit = provider(lift, () => fitParams(lift, data.profile, days, todayIdx));
    const sim = simulateLift({ lift, profile: data.profile, days, params: fit.params, obsUntil: todayIdx });
    const todayState = sim.states[todayIdx]!;
    const todayPoint = toPoint(todayState, todayNum);
    // Don't draw the long flat "guess" before your first logged set: start a week before it.
    const firstObs = sim.observations[0] ? dayNum(sim.observations[0].date) : todayNum;
    const start = Math.max(windowStart, Math.min(todayNum - 14, firstObs - 7));
    const series = sim.states.filter((s) => s.day >= start).map((s) => toPoint(s, todayNum));
    const ago = sim.states[todayIdx - 28];
    let peak: { date: ISODate; e1rm: number } | null = null;
    for (const s of sim.states.slice(todayIdx, todayIdx + 15)) {
      if (!peak || s.e1rm > peak.e1rm) peak = { date: isoOf(s.day), e1rm: s.e1rm };
    }
    const hasData = sim.nObs > 0;
    return {
      lift,
      today: todayPoint,
      series,
      observations: sim.observations.filter((o) => dayNum(o.date) >= windowStart),
      factors: factorsFor(lift, data, days, todayIdx, fit.params, sim),
      capacityTable: capacityTable(todayState.e1rm, fit.params.repConstant),
      plan: hasData ? sessionPlan(todayState.e1rm, todayPoint.readiness, todayState.F, fit.params.repConstant) : null,
      params: toTwinParams(fit.params, fit.nObs, fit.personal ? "personal" : "prior"),
      trend28d: ago && hasData ? round1(todayState.capacity - ago.capacity) : null,
      peakDate: peak?.date ?? null,
    };
  });

  const past = days.slice(Math.max(0, todayIdx - 13), todayIdx + 1);
  const completeness = past.length
    ? past.reduce((a, d) => a + (d.sleepHours != null ? 0.5 : 0) + (d.calories != null ? 0.5 : 0), 0) / past.length
    : 0;

  return {
    generatedAt: new Date().toISOString(),
    today: opts.today,
    lifts,
    dataCompleteness: Math.round(completeness * 100) / 100,
    alerts: buildAlerts(data, days, todayIdx, lifts),
    disclaimer: DISCLAIMER,
  };
}

function buildAlerts(data: TwinData, days: Day[], todayIdx: number, lifts: LiftTwin[]): TwinAlert[] {
  const alerts: TwinAlert[] = [...conditionAlerts(data.profile.conditions)];
  const week = days.slice(Math.max(0, todayIdx - 6), todayIdx + 1);
  const sleeps = week.map((d) => d.sleepHours).filter((x): x is number => x != null);
  if (sleeps.length >= 3) {
    const avg = sleeps.reduce((a, b) => a + b, 0) / sleeps.length;
    if (avg < 6.5) alerts.push({ level: "warn", message: `You've averaged ${avg.toFixed(1)} h of sleep this week. That is the biggest recovery lever you have.` });
  }
  const drinks = days.slice(Math.max(0, todayIdx - 2), todayIdx + 1).reduce((a, d) => a + d.alcoholDrinks, 0);
  if (drinks >= 5) alerts.push({ level: "warn", message: `${drinks} drinks in the last 3 days. Expect slower recovery for the next 1-2 days.` });
  const proteinDays = week.filter((d) => d.proteinG != null);
  if (proteinDays.length >= 3) {
    const gkg = proteinDays.reduce((a, d) => a + d.proteinG! / d.bodyweightKg, 0) / proteinDays.length;
    if (gkg < 1.2) alerts.push({ level: "info", message: `Protein is averaging ${gkg.toFixed(1)} g/kg. Aim for about 1.6-2.2 g/kg to recover and grow.` });
  }
  const today = days[todayIdx]!;
  const injured = Object.entries(today.injuryLoad).filter(([, v]) => v >= 3);
  if (injured.length) alerts.push({ level: "danger", message: `An active injury is significantly limiting your ${injured.map(([l]) => l).join(", ")}. Avoid max attempts and see a clinician if pain persists or gets worse.` });
  for (const l of lifts) {
    if (l.today && l.today.fatigue > 0.12) alerts.push({ level: "warn", message: `${cap(l.lift)} fatigue is high (${Math.round(l.today.fatigue * 100)}%). A lighter day or deload will likely help more than pushing.` });
    if (l.params.fittedOn < 3) alerts.push({ level: "info", message: `Log a few more ${l.lift} sessions with RPE (or calibrate with a real max) so the twin can learn your ${l.lift}.` });
  }
  return alerts;
}

const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/* ------------------------------------------------------------------ */

function applyScenario(day: Day, s: ScenarioDay | undefined): Day {
  const d: Day = { ...day, exercises: [...day.exercises], cardio: [...day.cardio] };
  if (s) {
    if (s.alcoholDrinks != null) d.alcoholDrinks = s.alcoholDrinks;
    if (s.proteinG != null) d.proteinG = s.proteinG;
    if (s.calories != null) d.calories = s.calories;
    if (s.stress != null) d.stress = s.stress;
    if (s.exercises) d.exercises.push(...s.exercises);
    if (s.sleepHours != null) d.sleepHours = s.sleepHours;
  }
  return d;
}

export function simulateScenario(
  data: TwinData, input: SimulationInput, today: ISODate, provider: ParamsProvider = noCache,
): SimulationResult {
  const target = dayNum(input.targetDate);
  const todayNum = dayNum(today);
  const ahead = Math.max(1, target - todayNum);
  const { days, todayIdx } = prepare(data, today, 120, ahead);
  const fit = provider(input.lift, () => fitParams(input.lift, data.profile, days, todayIdx));
  const byDate = new Map(input.days.map((d) => [dayNum(d.date), d]));
  const scenarioDays = days.map((d) => (d.day > todayNum || (d.day === todayNum && byDate.has(d.day)) ? applyScenario(d, byDate.get(d.day)) : d));

  const run = (ds: Day[]) => simulateLift({ lift: input.lift, profile: data.profile, days: ds, params: fit.params, obsUntil: todayIdx - (byDate.has(todayNum) ? 1 : 0) });
  const base = run(days);
  const scen = run(scenarioDays);
  const at = (r: SimResult) => r.states.find((s) => s.day === target) ?? r.states[r.states.length - 1]!;
  const b = at(base);
  const s = at(scen);
  const diff = round1(s.e1rm - b.e1rm);
  const series = scen.states.filter((st) => st.day >= todayNum - 7 && st.day <= target).map((st) => toPoint(st, todayNum));
  const explanation =
    Math.abs(diff) < 0.5
      ? `This plan leaves your ${input.lift} about where your current habits would put it on ${input.targetDate}.`
      : diff > 0
        ? `This plan puts your ${input.lift} about ${diff} kg higher on ${input.targetDate} than keeping your current habits.`
        : `This plan costs you about ${-diff} kg on your ${input.lift} by ${input.targetDate} compared with keeping your current habits. ` +
          `Fatigue on that day: ${Math.round(s.F * 100)}% (vs ${Math.round(b.F * 100)}%).`;
  return {
    lift: input.lift,
    targetDate: input.targetDate,
    scenarioE1rm: round1(s.e1rm),
    baselineE1rm: round1(b.e1rm),
    series,
    explanation,
  };
}

/* ------------------------------------------------------------------ */

/** Predicted 1RM on a date with the current data (and freshly fitted params). */
/**
 * `priorOnly`: predict from data BEFORE `date` only (what the twin would have said that morning),
 * used as the "before" of a calibration so other sets that day don't leak into the prediction.
 */
export function predictOn(data: TwinData, date: ISODate, lift: MainLift, today: ISODate, priorOnly = false) {
  const { days, todayIdx } = prepare(data, today, 120, Math.max(0, dayNum(date) - dayNum(today)));
  const dateIdx = days.findIndex((d) => d.day === dayNum(date));
  const obsUntil = priorOnly && dateIdx >= 0 ? dateIdx - 1 : todayIdx;
  const fit = fitParams(lift, data.profile, days, obsUntil);
  const sim = simulateLift({ lift, profile: data.profile, days, params: fit.params, obsUntil });
  const st = sim.states.find((s) => s.day === dayNum(date)) ?? sim.states[todayIdx]!;
  return { e1rm: round1(st.e1rm), params: toTwinParams(fit.params, fit.nObs, fit.personal ? "personal" : "prior"), sim };
}

export function calibrationMessage(
  lift: MainLift, weightKg: number, reps: number, before: ReturnType<typeof predictOn>, after: ReturnType<typeof predictOn>, observed: number,
): CalibrationResult {
  const surprise = round1(observed - before.e1rm);
  const parts: string[] = [];
  parts.push(
    `You did ${weightKg} kg x ${reps} on ${lift}, which works out to about ${round1(observed)} kg. I predicted ${before.e1rm} kg ` +
    `(${surprise >= 0 ? "+" : ""}${surprise} kg).`,
  );
  if (Math.abs(surprise) >= 1) parts.push(surprise > 0 ? "I've raised your baseline." : "I've lowered your baseline a little.");
  const rc0 = before.params.repConstant;
  const rc1 = after.params.repConstant;
  if (Math.abs(rc1 - rc0) >= 0.5) {
    parts.push(
      rc1 < rc0
        ? `I also learned that your heavy singles are stronger than your rep sets suggest (rep constant ${rc0} -> ${rc1}), so I'll estimate your max higher from rep work from now on.`
        : `I also learned you hold reps well at lighter weights (rep constant ${rc0} -> ${rc1}), so I'll estimate your max a bit lower from high-rep sets.`,
    );
  }
  if (after.params.source === "prior") parts.push(`I'll start personalising once you have ${6} or more logged ${lift} sessions.`);
  return { before: { e1rm: before.e1rm, params: before.params }, after: { e1rm: after.e1rm, params: after.params }, surprise, message: parts.join(" ") };
}

export { PRIORS, addDays };
