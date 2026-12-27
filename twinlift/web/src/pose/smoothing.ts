/**
 * One-Euro filter (Casiez, Roussel & Vogel, CHI 2012): a low-pass filter whose cutoff rises with
 * speed, so slow movement is smoothed heavily (removes jitter) and fast movement lags little.
 */
import type { Landmark, PoseFrame } from "./types";

class LowPass {
  private y: number | null = null;
  filter(x: number, alpha: number): number {
    this.y = this.y === null ? x : alpha * x + (1 - alpha) * this.y;
    return this.y;
  }
  last(): number | null { return this.y; }
  reset() { this.y = null; }
}

const alphaFor = (cutoff: number, dt: number) => {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
};

export class OneEuro {
  private x = new LowPass();
  private dx = new LowPass();
  private tPrev: number | null = null;
  constructor(private minCutoff = 1.5, private beta = 0.6, private dCutoff = 1.0) {}
  filter(value: number, t: number): number {
    if (this.tPrev === null || t <= this.tPrev) {
      this.tPrev = t;
      this.dx.filter(0, 1);
      return this.x.filter(value, 1);
    }
    const dt = t - this.tPrev;
    this.tPrev = t;
    const prev = this.x.last() ?? value;
    const edx = this.dx.filter((value - prev) / dt, alphaFor(this.dCutoff, dt));
    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    return this.x.filter(value, alphaFor(cutoff, dt));
  }
  reset() { this.x.reset(); this.dx.reset(); this.tPrev = null; }
}

/** Smooth every landmark coordinate over time. Gaps longer than `maxGapSec` reset the filters. */
export function smoothFrames(frames: PoseFrame[], maxGapSec = 0.5): PoseFrame[] {
  const filters = new Map<number, OneEuro[]>();
  let lastSeen = -Infinity;
  return frames.map((f) => {
    if (!f.landmarks) return { t: f.t, landmarks: null };
    if (f.t - lastSeen > maxGapSec) filters.clear();
    lastSeen = f.t;
    const out: Landmark[] = f.landmarks.map((lm, i) => {
      let fl = filters.get(i);
      if (!fl) { fl = [new OneEuro(), new OneEuro(), new OneEuro()]; filters.set(i, fl); }
      return {
        x: fl[0]!.filter(lm.x, f.t),
        y: fl[1]!.filter(lm.y, f.t),
        z: fl[2]!.filter(lm.z, f.t),
        visibility: lm.visibility,
      };
    });
    return { t: f.t, landmarks: out };
  });
}
