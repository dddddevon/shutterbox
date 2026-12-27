/**
 * The rep curve: how a set of N reps at weight W relates to your one-rep max.
 *
 *   1RM = W * (1 + (repsToFailure - 1) / repConstant)
 *
 * repsToFailure = reps done + reps in reserve (RIR = 10 - RPE).
 * repConstant around 26 matches the classic Epley/Brzycki tables for most lifters.
 * It is PERSONAL: lifters with more fast-twitch fibres lose reps faster as the weight goes up
 * (smaller constant, so a 6-rep set implies a bigger max), endurance-type lifters the opposite.
 * The twin learns it from your sets and especially from real max attempts (see fit.ts).
 */
import type { SetEntry } from "../../../shared/types.js";

export const DEFAULT_REP_CONSTANT = 26;
/** RIR assumed when a set has no RPE. Most logged working sets are 1-3 reps shy of failure. */
export const DEFAULT_RIR = 2;

export function rirOf(set: Pick<SetEntry, "rpe" | "isMaxAttempt" | "reps">): number {
  if (set.rpe != null) return Math.max(0, 10 - set.rpe);
  if (set.isMaxAttempt) return 0;
  return DEFAULT_RIR;
}

export function e1rmOf(weightKg: number, reps: number, rir: number, repConstant: number): number {
  const rtf = reps + rir;
  return weightKg * (1 + (rtf - 1) / repConstant);
}

/** The weight you can lift for `reps` reps with `rir` in reserve, given a 1RM. */
export function weightFor(oneRm: number, reps: number, rir: number, repConstant: number): number {
  return oneRm / (1 + (reps + rir - 1) / repConstant);
}

/** Reps to failure possible at a given fraction of 1RM. */
export function repsToFailureAt(intensity: number, repConstant: number): number {
  if (intensity >= 1) return 1;
  return 1 + repConstant * (1 / intensity - 1);
}

/**
 * How noisy an e1RM estimate from this set is, as a fraction of the e1RM (1 standard deviation).
 * Singles taken to a true max are very informative; high-rep sets and sets without RPE much less.
 */
export function observationNoise(set: Pick<SetEntry, "rpe" | "isMaxAttempt" | "reps">): number {
  const rtf = set.reps + rirOf(set);
  let sd = 0.015 + 0.009 * Math.max(0, rtf - 1);
  if (set.rpe == null && !set.isMaxAttempt) sd += 0.025;
  if (set.isMaxAttempt && set.reps === 1) sd = 0.01;
  return Math.min(sd, 0.2);
}
