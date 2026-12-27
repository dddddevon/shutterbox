/**
 * Personalisation: the "learning" part of the twin.
 *
 * We look for the parameters that make the Kalman filter least surprised by your logged sets
 * (maximum likelihood), while pulling gently toward population averages (a Bayesian prior), so
 * a few odd sessions can't produce silly values. This is MAP estimation, solved with the
 * Nelder-Mead simplex method (no gradients needed, robust, ~100 lines, easy to follow).
 *
 * Why not a neural network? You have tens to hundreds of data points, not millions. A small
 * physiological model with 6 learnable numbers generalises far better on that much data,
 * and every number means something you can read on the screen.
 */
import type { MainLift, Profile } from "../../../shared/types.js";
import type { Day } from "./lifestyle.js";
import { PRIORS, simulateLift, type Params } from "./engine.js";

const KEYS = ["repConstant", "halfLife", "fatigueGain", "sleepSens", "alcoholSens", "nutritionSens"] as const;
/** Prior width for each parameter, in log units (0.15 = about ±15%). */
const PRIOR_SD = [0.15, 0.35, 0.4, 0.5, 0.5, 0.5];
/** Hard limits as multiples of the prior. */
const LIMIT = 0.9; // |log ratio| <= 0.9  ->  0.4x .. 2.5x

export const MIN_OBS_TO_PERSONALISE = 6;

function decode(x: number[], prior: Params): Params {
  const p = { ...prior };
  KEYS.forEach((k, i) => {
    const v = Math.max(-LIMIT, Math.min(LIMIT, x[i]!));
    p[k] = prior[k] * Math.exp(v);
  });
  return p;
}

export interface FitResult {
  params: Params;
  nObs: number;
  personal: boolean;
}

export function fitParams(lift: MainLift, profile: Profile, days: Day[], obsUntil: number): FitResult {
  const prior = PRIORS[lift];
  const base = simulateLift({ lift, profile, days, params: prior, obsUntil });
  if (base.nObs < MIN_OBS_TO_PERSONALISE) return { params: prior, nObs: base.nObs, personal: false };

  const objective = (x: number[]) => {
    const sim = simulateLift({ lift, profile, days, params: decode(x, prior), obsUntil });
    let penalty = 0;
    x.forEach((v, i) => { penalty += (v * v) / (2 * PRIOR_SD[i]! ** 2); });
    return sim.nll + penalty;
  };
  const best = nelderMead(objective, new Array(KEYS.length).fill(0), { step: 0.15, maxIter: 250 });
  return { params: decode(best, prior), nObs: base.nObs, personal: true };
}

/** Classic Nelder-Mead minimiser. */
export function nelderMead(
  f: (x: number[]) => number,
  x0: number[],
  { step = 0.1, maxIter = 200, tol = 1e-6 } = {},
): number[] {
  const n = x0.length;
  let simplex: { x: number[]; v: number }[] = [{ x: x0, v: f(x0) }];
  for (let i = 0; i < n; i++) {
    const x = [...x0];
    x[i]! += step;
    simplex.push({ x, v: f(x) });
  }
  const combine = (a: number[], b: number[], t: number) => a.map((ai, i) => ai + t * (b[i]! - ai));

  for (let iter = 0; iter < maxIter; iter++) {
    simplex.sort((a, b) => a.v - b.v);
    const best = simplex[0]!;
    const worst = simplex[n]!;
    if (Math.abs(worst.v - best.v) < tol) break;
    // Centroid of all but the worst point.
    const c = new Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += simplex[i]!.x[j]! / n;

    const xr = combine(c, worst.x, -1); // reflect
    const vr = f(xr);
    if (vr < best.v) {
      const xe = combine(c, worst.x, -2); // expand
      const ve = f(xe);
      simplex[n] = ve < vr ? { x: xe, v: ve } : { x: xr, v: vr };
    } else if (vr < simplex[n - 1]!.v) {
      simplex[n] = { x: xr, v: vr };
    } else {
      const xc = combine(c, worst.x, 0.5); // contract
      const vc = f(xc);
      if (vc < worst.v) {
        simplex[n] = { x: xc, v: vc };
      } else {
        // Shrink toward the best point.
        simplex = simplex.map((p, i) => (i === 0 ? p : { x: combine(best.x, p.x, 0.5), v: 0 }));
        for (let i = 1; i <= n; i++) simplex[i]!.v = f(simplex[i]!.x);
      }
    }
  }
  simplex.sort((a, b) => a.v - b.v);
  return simplex[0]!.x;
}
