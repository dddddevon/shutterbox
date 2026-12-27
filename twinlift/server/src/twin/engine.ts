/**
 * The digital twin's core: a day-by-day simulation of one lift.
 *
 * State carried from day to day:
 *   B  baseline strength (kg)        – estimated with a Kalman filter from your sets
 *   G  training adaptation (fraction) – builds with training, fades over ~30 days without it
 *   F  fatigue (fraction)             – jumps after hard sessions, clears with a half-life
 *                                       that gets longer when you sleep/eat badly or drink
 *
 *   capacity  C = B * (1 + G)
 *   predicted 1RM today  M = C * (1 - F) * A        (A = same-day acute modifier)
 *
 * This is a version of the Banister fitness-fatigue model (1975) with lifestyle-dependent
 * fatigue clearance, plus a Kalman filter so every logged set corrects the estimate.
 * The filter's "surprise" scores (negative log-likelihood) are what fit.ts minimises to learn
 * your personal parameters.
 */
import type { MainLift, Observation, Profile, SetEntry, TwinParams } from "../../../shared/types.js";
import { isoOf } from "./dates.js";
import {
  acuteOf, adaptationOf, ageHalfLifeScale, dayTerms, recoveryOf, type Day, type Neutralize,
} from "./lifestyle.js";
import { DEFAULT_REP_CONSTANT, e1rmOf, observationNoise, repsToFailureAt, rirOf } from "./rep-curve.js";
import { CARDIO_STRESS, TRANSFER } from "./transfer.js";

export interface Params {
  repConstant: number;
  halfLife: number;
  fatigueGain: number;
  sleepSens: number;
  alcoholSens: number;
  nutritionSens: number;
}

/** Population starting points. Deadlifts are slowest to recover from, bench the fastest. */
export const PRIORS: Record<MainLift, Params> = {
  squat:    { repConstant: 26, halfLife: 2.0, fatigueGain: 0.015, sleepSens: 1, alcoholSens: 1, nutritionSens: 1 },
  bench:    { repConstant: 26, halfLife: 1.6, fatigueGain: 0.014, sleepSens: 1, alcoholSens: 1, nutritionSens: 1 },
  deadlift: { repConstant: 24, halfLife: 2.4, fatigueGain: 0.017, sleepSens: 1, alcoholSens: 1, nutritionSens: 1 },
};

/** Adaptation per stress unit, and how fast it fades (days). */
const ADAPT_GAIN = 0.0012;
const ADAPT_TAU = 30;
/** Day-to-day random drift allowed in baseline strength (fraction, 1 sd). */
const DRIFT_SD = 0.0025;
/** Extra unexplained day-to-day variation in performance (fraction, 1 sd). */
const DAY_NOISE_SD = 0.02;

export interface DayState {
  day: number;
  B: number;
  G: number;
  F: number;
  A: number;
  capacity: number;
  e1rm: number;
  sd: number;
  stress: number;
  acuteParts: Record<string, number>;
}

export interface SimResult {
  states: DayState[];
  observations: Observation[];
  nll: number;
  nObs: number;
}

export interface SimOptions {
  lift: MainLift;
  profile: Profile;
  days: Day[];
  params: Params;
  neutral?: Neutralize;
  /** Use these baselines instead of filtering (for counterfactual "what if" runs). */
  fixedB?: number[];
  /** Sets on days with index > obsUntil are plans, not observations. */
  obsUntil?: number;
  /** Treat all fatigue as zero (to measure what fatigue costs you). */
  noFatigue?: boolean;
}

/** Rough starting strength from bodyweight, sex and training age, before any sets are logged. */
export function priorBaseline(lift: MainLift, profile: Profile, bodyweightKg: number): number {
  const female = profile.sex === "female";
  const ratio = female
    ? { squat: 1.05, bench: 0.62, deadlift: 1.3 }[lift]
    : { squat: 1.5, bench: 1.05, deadlift: 1.85 }[lift];
  const ta = profile.trainingAgeYears ?? 2;
  const exp = ta < 1 ? 0.75 : ta < 3 ? 0.9 : Math.min(1.15, 1 + (ta - 3) * 0.03);
  return Math.round(bodyweightKg * ratio * exp);
}

/** Training stress of one set, in units where 5 reps at 80% of max = 1. */
export function setStress(set: SetEntry, intensity: number, rir: number): number {
  const proximity = 1 + 0.15 * Math.max(0, 3 - rir);
  return (set.reps / 5) * (intensity / 0.8) ** 2 * proximity;
}

/** Stress the day's training puts on `lift`, given that lift's current capacity. */
export function dayStress(day: Day, lift: MainLift, capacity: number, repConstant: number): number {
  let s = 0;
  for (const ex of day.exercises) {
    const t = TRANSFER[ex.exercise]?.[lift] ?? 0.1;
    if (t === 0) continue;
    for (const set of ex.sets) {
      if (set.reps <= 0) continue;
      let intensity: number;
      let rir: number;
      if (ex.exercise === lift && capacity > 0) {
        intensity = Math.min(1.05, set.weightKg / capacity);
        rir = set.rpe != null ? 10 - set.rpe : Math.max(0, repsToFailureAt(intensity, repConstant) - set.reps);
      } else {
        // Accessory / other lift: intensity inferred from reps + RPE on a population rep curve.
        rir = rirOf(set);
        intensity = 1 / (1 + (set.reps + rir - 1) / DEFAULT_REP_CONSTANT);
      }
      // A missed rep is still hard work: count it at full intensity.
      s += t * setStress(set, intensity, set.failed ? 0 : rir);
    }
  }
  for (const c of day.cardio) {
    const hr = c.avgHr ? Math.min(2, Math.max(0.5, (c.avgHr / 140) ** 2)) : 1;
    s += (CARDIO_STRESS[c.kind]?.[lift] ?? 0.2) * (c.minutes / 30) * hr;
  }
  return s;
}

/** The single most informative set for this lift today, or null. */
export function bestObservationSet(day: Day, lift: MainLift, repConstant: number): SetEntry | null {
  let best: SetEntry | null = null;
  let bestScore = -Infinity;
  for (const ex of day.exercises) {
    if (ex.exercise !== lift) continue;
    for (const set of ex.sets) {
      if (set.failed || set.reps < 1 || set.reps > 15 || set.weightKg <= 0) continue;
      const e = e1rmOf(set.weightKg, set.reps, rirOf(set), repConstant);
      // Prefer max attempts, then the highest e1RM, discounted by noise.
      const score = e * (1 - observationNoise(set)) + (set.isMaxAttempt ? 1e6 : 0);
      if (score > bestScore) { bestScore = score; best = set; }
    }
  }
  return best;
}

export function simulateLift(opts: SimOptions): SimResult {
  const { lift, profile, days, params } = opts;
  const neutral = opts.neutral ?? {};
  const obsUntil = opts.obsUntil ?? days.length - 1;
  const sens = { sleep: params.sleepSens, alcohol: params.alcoholSens, nutrition: params.nutritionSens };

  let B = opts.fixedB?.[0] ?? priorBaseline(lift, profile, days[0]?.bodyweightKg ?? 80);
  let P = (0.35 * B) ** 2; // very unsure before the first logged set
  let G = 0.03;
  let F = 0.02;
  let nll = 0;
  let nObs = 0;
  const states: DayState[] = [];
  const observations: Observation[] = [];

  for (let i = 0; i < days.length; i++) {
    const day = days[i]!;
    if (opts.fixedB) B = opts.fixedB[i] ?? B;
    const acute = acuteOf(days, i, lift, neutral);
    const A = acute.total;
    const fat = opts.noFatigue ? 0 : F;
    const H = (1 + G) * (1 - fat) * A; // predicted 1RM = H * B

    // 1) Learn from today's best set (Kalman update on B).
    if (i <= obsUntil) {
      const set = bestObservationSet(day, lift, params.repConstant);
      if (set) {
        const z = e1rmOf(set.weightKg, set.reps, rirOf(set), params.repConstant);
        const predicted = H * B;
        const R = (z * observationNoise(set)) ** 2 + (z * DAY_NOISE_SD) ** 2;
        const S = H * H * P + R;
        const innovation = z - predicted;
        nll += 0.5 * (Math.log(2 * Math.PI * S) + (innovation * innovation) / S);
        nObs++;
        if (!opts.fixedB) {
          const K = (P * H) / S;
          B += K * innovation;
          P *= 1 - K * H;
        }
        observations.push({
          date: isoOf(day.day),
          e1rm: round1(z),
          weightKg: set.weightKg,
          reps: set.reps,
          rpe: set.rpe ?? null,
          isMaxAttempt: !!set.isMaxAttempt,
          predictedBefore: round1(predicted),
        });
      }
    }

    const capacity = B * (1 + G);
    const e1rm = capacity * (1 - fat) * A;
    const sd = Math.sqrt(H * H * P + (e1rm * DAY_NOISE_SD) ** 2);

    // 2) Today's training adds fatigue and (slowly) adaptation.
    const stress = dayStress(day, lift, capacity, params.repConstant);
    states.push({ day: day.day, B, G, F: fat, A, capacity, e1rm, sd, stress, acuteParts: acute.parts });

    // 3) Overnight: fatigue clears at a lifestyle-dependent rate.
    const terms = dayTerms(profile, day, days[i + 1], sens, neutral);
    const R = recoveryOf(terms);
    const E = adaptationOf(terms);
    const halfLife = (params.halfLife * ageHalfLifeScale(day.age, neutral)) / R;
    F = Math.min(0.6, F * Math.pow(2, -1 / halfLife) + params.fatigueGain * stress);
    G = G * Math.exp(-1 / ADAPT_TAU) + ADAPT_GAIN * stress * E;
    if (!opts.fixedB) P += (DRIFT_SD * B) ** 2;
  }

  return { states, observations, nll, nObs };
}

export function toTwinParams(p: Params, fittedOn: number, source: "prior" | "personal"): TwinParams {
  return {
    repConstant: round1(p.repConstant),
    fatigueHalfLifeDays: round1(p.halfLife),
    fatigueGain: Math.round(p.fatigueGain * 10000) / 10000,
    sleepSensitivity: round2(p.sleepSens),
    alcoholSensitivity: round2(p.alcoholSens),
    nutritionSensitivity: round2(p.nutritionSens),
    fittedOn,
    source,
  };
}

export const round1 = (x: number) => Math.round(x * 10) / 10;
export const round2 = (x: number) => Math.round(x * 100) / 100;
