/**
 * Pure kinematics: turns a sequence of pose landmarks into the numbers in `FormMetrics`.
 * No DOM, no MediaPipe: everything here is unit-tested with synthetic skeletons.
 *
 * Conventions
 *  - Input landmarks are normalised image coordinates (x, y in 0..1, y DOWN). Because x and y are
 *    normalised by different image sides, x is multiplied by the aspect ratio (width/height) first,
 *    so both axes share one unit.
 *  - Heights and distances are then divided by the lifter's estimated body height, so results are
 *    in "body heights" and comparable between people and camera distances.
 *  - "Up" is positive for vertical positions and velocities.
 *  - The bar is not tracked directly. Its proxy is: squat -> shoulders (bar on the traps),
 *    bench and deadlift -> wrists (hands hold the bar).
 */
import type { Anthropometry, CameraView, FormMetrics, MainLift, RepMetrics } from "../../../shared/types";
import { KEY_POINTS, LM } from "./landmarks";
import type { Landmark, PoseFrame } from "./types";

export interface MetricsOptions {
  lift: MainLift;
  /** Camera view; detected from the landmarks when omitted. */
  view?: CameraView;
  /** Sampling rate of `frames`. */
  fps: number;
  /** Video width / height. */
  aspect: number;
}

interface P { x: number; y: number; v: number }

const VIS_OK = 0.5;
const deg = (rad: number) => (rad * 180) / Math.PI;
const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a: P, b: P): P => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, v: Math.min(a.v, b.v) });
const finite = (xs: number[]) => xs.filter((x) => Number.isFinite(x));

export function percentile(xs: number[], q: number): number {
  const s = finite(xs).sort((a, b) => a - b);
  if (s.length === 0) return NaN;
  const i = (s.length - 1) * q;
  const lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo]! + (s[hi]! - s[lo]!) * (i - lo);
}
const median = (xs: number[]) => percentile(xs, 0.5);

function pt(lms: Landmark[], i: number, aspect: number): P {
  const l = lms[i];
  if (!l) return { x: NaN, y: NaN, v: 0 };
  return { x: l.x * aspect, y: l.y, v: l.visibility ?? 1 };
}

/** Share of frames where all the lifting-relevant points are visible. */
export function trackingQuality(frames: PoseFrame[]): number {
  if (frames.length === 0) return 0;
  let good = 0;
  for (const f of frames) {
    if (!f.landmarks) continue;
    const vis = KEY_POINTS.map((i) => f.landmarks![i]?.visibility ?? 0);
    if (vis.reduce((s, v) => s + v, 0) / vis.length >= VIS_OK) good++;
  }
  return good / frames.length;
}

/**
 * Guess the camera angle from how wide the shoulders look compared with the torso length.
 * Front: shoulders look about as wide as half the torso or more. Side: they overlap.
 */
export function detectView(frames: PoseFrame[], aspect: number): CameraView {
  const ratios: number[] = [];
  for (const f of frames) {
    if (!f.landmarks) continue;
    const ls = pt(f.landmarks, LM.lShoulder, aspect), rs = pt(f.landmarks, LM.rShoulder, aspect);
    const lh = pt(f.landmarks, LM.lHip, aspect), rh = pt(f.landmarks, LM.rHip, aspect);
    if (Math.min(ls.v, rs.v, lh.v, rh.v) < 0.3) {
      // In a true side view the far shoulder is often "invisible"; count that as side-like.
      if (Math.max(ls.v, rs.v) >= VIS_OK && Math.max(lh.v, rh.v) >= VIS_OK) ratios.push(0.1);
      continue;
    }
    const torso = dist(mid(ls, rs), mid(lh, rh));
    if (torso > 1e-6) ratios.push(Math.abs(ls.x - rs.x) / torso);
  }
  if (ratios.length < 3) return "unknown";
  const r = median(ratios);
  if (r > 0.5) return "front";
  if (r < 0.22) return "side";
  return "45deg";
}

/** Which side of the body faces the camera (more visible). */
export function visibleSide(frames: PoseFrame[]): "l" | "r" {
  let l = 0, r = 0;
  const L = [LM.lShoulder, LM.lElbow, LM.lWrist, LM.lHip, LM.lKnee, LM.lAnkle];
  const R = [LM.rShoulder, LM.rElbow, LM.rWrist, LM.rHip, LM.rKnee, LM.rAnkle];
  for (const f of frames) {
    if (!f.landmarks) continue;
    for (const i of L) l += f.landmarks[i]?.visibility ?? 0;
    for (const i of R) r += f.landmarks[i]?.visibility ?? 0;
  }
  return l >= r ? "l" : "r";
}

/** Linear interpolation over short NaN gaps (dropped frames); long gaps stay NaN. */
export function fillGaps(xs: number[], maxGap = 6): number[] {
  const out = xs.slice();
  let i = 0;
  while (i < out.length) {
    if (Number.isFinite(out[i]!)) { i++; continue; }
    let j = i;
    while (j < out.length && !Number.isFinite(out[j]!)) j++;
    const left = i - 1, right = j;
    if (left >= 0 && right < out.length && j - i <= maxGap) {
      for (let k = i; k < j; k++) out[k] = out[left]! + ((out[right]! - out[left]!) * (k - left)) / (right - left);
    }
    i = j;
  }
  return out;
}

const movingAverage = (xs: number[], w = 3) =>
  xs.map((_, i) => {
    const a = Math.max(0, i - Math.floor(w / 2)), b = Math.min(xs.length, i + Math.ceil(w / 2));
    const win = finite(xs.slice(a, b));
    return win.length ? win.reduce((s, v) => s + v, 0) / win.length : NaN;
  });

/** Central-difference derivative. */
export function derivative(xs: number[], t: number[]): number[] {
  return xs.map((_, i) => {
    const a = Math.max(0, i - 1), b = Math.min(xs.length - 1, i + 1);
    const dt = t[b]! - t[a]!;
    return dt > 0 ? (xs[b]! - xs[a]!) / dt : 0;
  });
}

/** Per-frame joint positions we need, for one side (or the midline). */
interface Series {
  shoulder: P[]; elbow: P[]; wrist: P[]; hip: P[]; knee: P[]; ankle: P[]; heel: P[]; toe: P[];
}

function sideSeries(frames: PoseFrame[], side: "l" | "r" | "mid", aspect: number): Series {
  const pick = (f: PoseFrame, l: number, r: number): P => {
    if (!f.landmarks) return { x: NaN, y: NaN, v: 0 };
    const a = pt(f.landmarks, l, aspect), b = pt(f.landmarks, r, aspect);
    const p = side === "l" ? a : side === "r" ? b : mid(a, b);
    return p.v < 0.2 ? { x: NaN, y: NaN, v: p.v } : p;
  };
  const s = (l: number, r: number) => frames.map((f) => pick(f, l, r));
  return {
    shoulder: s(LM.lShoulder, LM.rShoulder), elbow: s(LM.lElbow, LM.rElbow), wrist: s(LM.lWrist, LM.rWrist),
    hip: s(LM.lHip, LM.rHip), knee: s(LM.lKnee, LM.rKnee), ankle: s(LM.lAnkle, LM.rAnkle),
    heel: s(LM.lHeel, LM.rHeel), toe: s(LM.lToe, LM.rToe),
  };
}

/**
 * Body height from segment lengths: shoulder->hip->knee->ankle is about 78% of standing height
 * (anthropometric tables, e.g. Drillis & Contini). The 80th percentile is used because 2D
 * projection can only make segments look shorter, never longer.
 */
export function estimateBodyHeight(s: Series): number {
  const sums = s.shoulder.map((_, i) => dist(s.shoulder[i]!, s.hip[i]!) + dist(s.hip[i]!, s.knee[i]!) + dist(s.knee[i]!, s.ankle[i]!));
  const h = percentile(sums, 0.8) / 0.78;
  return Number.isFinite(h) && h > 0 ? h : NaN;
}

export interface RepWindow {
  /** Concentric start / end frame indices. */
  cs: number; ce: number;
  /** Eccentric start / end, if seen. */
  es: number | null; ee: number | null;
  /** Bottom frame (lowest bar position) of this rep. */
  bottom: number;
}

/**
 * Split the bar-height signal into reps using hysteresis bands: a rep must go below the 25%
 * band and back above the 75% band of the set's range. Works for lifts that start at the top
 * (squat, bench) and the bottom (deadlift): each concentric is "lowest point -> next highest point".
 */
export function segmentReps(h: number[], lift: MainLift, minRange = 0.05): RepWindow[] {
  const lo = percentile(h, 0.03), hi = percentile(h, 0.97);
  const range = hi - lo;
  if (!Number.isFinite(range) || range < minRange) return [];
  const hn = h.map((v) => (v - lo) / range);

  // Alternating extrema from band crossings.
  type Ext = { kind: "top" | "bottom"; i: number };
  const ext: Ext[] = [];
  let band: "high" | "low" | null = null;
  let best = -1;
  const flush = () => { if (band && best >= 0) ext.push({ kind: band === "high" ? "top" : "bottom", i: best }); };
  hn.forEach((v, i) => {
    if (!Number.isFinite(v)) return;
    const now: "high" | "low" | null = v > 0.75 ? "high" : v < 0.25 ? "low" : null;
    if (now === null) return;
    if (now !== band) { flush(); band = now; best = i; return; }
    if (band === "high" ? v > hn[best]! : v < hn[best]!) best = i;
  });
  flush();

  const reps: RepWindow[] = [];
  for (let k = 0; k < ext.length; k++) {
    const e = ext[k]!;
    const next = ext[k + 1];
    if (e.kind !== "bottom" || !next || next.kind !== "top") continue;
    const hb = h[e.i]!, ht = h[next.i]!;
    const r = ht - hb;
    // Concentric start: last frame near the bottom before rising (liftoff for the deadlift).
    let cs = e.i;
    for (let i = e.i; i < next.i; i++) if (h[i]! <= hb + 0.05 * r) cs = i;
    // Concentric end: first frame near the top (lockout).
    let ce = next.i;
    for (let i = cs; i <= next.i; i++) if (h[i]! >= ht - 0.05 * r) { ce = i; break; }
    if (ce <= cs) continue;

    let es: number | null = null, ee: number | null = null;
    if (lift === "deadlift") {
      // Lowering after lockout, to the next bottom.
      const after = ext[k + 2];
      if (after && after.kind === "bottom") {
        const hb2 = h[after.i]!;
        es = next.i;
        for (let i = next.i; i <= after.i; i++) if (h[i]! >= ht - 0.05 * (ht - hb2)) es = i;
        ee = after.i;
        for (let i = es; i <= after.i; i++) if (h[i]! <= hb2 + 0.05 * (ht - hb2)) { ee = i; break; }
      }
    } else {
      const prev = ext[k - 1];
      if (prev && prev.kind === "top") {
        const htp = h[prev.i]!;
        es = prev.i;
        for (let i = prev.i; i <= e.i; i++) if (h[i]! >= htp - 0.05 * (htp - hb)) es = i;
        ee = e.i;
        for (let i = es; i <= e.i; i++) if (h[i]! <= hb + 0.05 * (htp - hb)) { ee = i; break; }
      }
    }
    reps.push({ cs, ce, es, ee, bottom: e.i });
  }
  return reps;
}

/** Torso angle from vertical (degrees): 0 = upright, 90 = horizontal. */
export function torsoAngle(shoulder: P, hip: P): number {
  return deg(Math.atan2(Math.abs(shoulder.x - hip.x), Math.max(1e-9, hip.y - shoulder.y)));
}

/** Angle at `vertex` between rays to a and b (degrees). */
export function jointAngle(a: P, vertex: P, b: P): number {
  const ux = a.x - vertex.x, uy = a.y - vertex.y, vx = b.x - vertex.x, vy = b.y - vertex.y;
  const c = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1);
  return deg(Math.acos(Math.max(-1, Math.min(1, c))));
}

/**
 * Minimum velocity threshold (velocity at a true 1RM), converted from the usual m/s figures
 * (squat ~0.3, bench ~0.17, deadlift ~0.15 m/s) into body heights/s for a ~1.75 m lifter.
 */
export const MVT: Record<MainLift, number> = { squat: 0.17, bench: 0.1, deadlift: 0.09 };

/**
 * RPE from velocity. Two signals, averaged when both exist:
 *  - Velocity loss within the set: ~0% loss ≈ 5+ reps in reserve, ~50% loss ≈ failure
 *    (after Sánchez-Medina & González-Badillo 2011), roughly 1 RIR per 10% loss.
 *  - Last-rep speed above the lift's minimum velocity threshold: ≈ 1 RIR per 0.035 BH/s.
 */
export function estimateRpe(lift: MainLift, repMeans: number[]): { velocityLoss: number | null; rpe: number | null } {
  const ms = finite(repMeans).filter((v) => v > 0);
  if (ms.length === 0) return { velocityLoss: null, rpe: null };
  const last = ms[ms.length - 1]!;
  const vl = ms.length >= 2 ? Math.max(0, 1 - last / Math.max(...ms)) : null;
  const rirAbs = Math.max(0, Math.min(5, (last - MVT[lift]) / 0.035));
  const rirVl = vl === null ? null : Math.max(0, Math.min(5, 5 - vl * 10));
  const rir = rirVl === null ? rirAbs : (rirAbs + rirVl) / 2;
  const rpe = Math.max(5, Math.min(10, Math.round((10 - rir) * 2) / 2));
  return { velocityLoss: vl === null ? null : Math.round(vl * 1000) / 1000, rpe };
}

/** Main entry: landmarks -> FormMetrics. */
export function computeFormMetrics(frames: PoseFrame[], opts: MetricsOptions): FormMetrics {
  const { lift, aspect } = opts;
  const t = frames.map((f) => f.t);
  const view = opts.view ?? detectView(frames, aspect);
  const quality = trackingQuality(frames);
  const durationSec = frames.length ? t[t.length - 1]! - t[0]! : 0;
  const base = { lift, view, fps: opts.fps, durationSec: Math.round(durationSec * 100) / 100, trackingQuality: Math.round(quality * 1000) / 1000 };
  const empty: FormMetrics = { ...base, reps: [], velocityLoss: null, estimatedRpe: null };
  if (frames.length < 5) return empty;

  const frontish = view === "front";
  const main = sideSeries(frames, frontish ? "mid" : visibleSide(frames), aspect);
  const L = sideSeries(frames, "l", aspect), R = sideSeries(frames, "r", aspect);
  const H = estimateBodyHeight(frontish ? sideSeries(frames, visibleSide(frames), aspect) : main);
  if (!Number.isFinite(H)) return empty;

  const barOf = (s: Series) => (lift === "squat" ? s.shoulder : s.wrist);
  const heightOf = (s: Series) => movingAverage(fillGaps(barOf(s).map((p) => -p.y / H)), 3);
  const h = heightOf(main);
  const v = derivative(h, t);
  const windows = segmentReps(h, lift);

  // Reference torso length when standing tall (for the flexion proxy).
  const torsoLen = main.shoulder.map((_, i) => dist(main.shoulder[i]!, main.hip[i]!));
  const hTop = percentile(h, 0.9);
  const standing = torsoLen.filter((_, i) => h[i]! >= hTop - 0.02);
  const torsoRef = median(standing.length ? standing : torsoLen);

  const sideView = view === "side" || view === "45deg";
  const reps: RepMetrics[] = windows.map((w, k) => {
    const { cs, ce } = w;
    const disp = h[ce]! - h[cs]!;
    const conSec = t[ce]! - t[cs]!;
    const idx = Array.from({ length: ce - cs + 1 }, (_, j) => cs + j);
    const prog = (i: number) => (h[i]! - h[cs]!) / (disp || 1);
    // "Early" phase for body-angle checks, anchored on the frame where the HIPS are lowest (not the
    // bar): in a good-morning squat the bar barely moves while the hips rise, so a bar-based window
    // would start too late and hide the fault. The window covers the first 30% of the time to lockout.
    const prevEnd = k > 0 ? windows[k - 1]!.ce : 0;
    const searchFrom = Math.max(prevEnd, cs - Math.round(opts.fps * (lift === "deadlift" ? 0.5 : 1)));
    let anchor = cs;
    for (let i = searchFrom; i <= cs; i++) {
      const y = main.hip[i]!.y;
      if (Number.isFinite(y) && (!Number.isFinite(main.hip[anchor]!.y) || y > main.hip[anchor]!.y)) anchor = i;
    }
    const tEarly = t[anchor]! + 0.3 * (t[ce]! - t[anchor]!);
    const early: number[] = [];
    for (let i = anchor; i <= ce && t[i]! <= tEarly; i++) early.push(i);
    const k30 = early.length ? early[early.length - 1]! : ce;

    // Sticking point: the slowest moment between 10% and 90% of the way up, if it is a real dip.
    let stickingPoint: number | null = null;
    const band = idx.filter((i) => prog(i) >= 0.1 && prog(i) <= 0.85);
    if (band.length >= 3) {
      let iMin = band[0]!;
      for (const i of band) if (v[i]! < v[iMin]!) iMin = i;
      const before = idx.filter((i) => i < iMin).map((i) => v[i]!);
      const after = idx.filter((i) => i > iMin).map((i) => v[i]!);
      const peakBefore = before.length ? Math.max(...before) : -Infinity;
      const peakAfter = after.length ? Math.max(...after) : -Infinity;
      // A real dip: faster before AND the bar speeds up again after. Natural slowing into lockout
      // (no re-acceleration) is not a sticking point.
      if (v[iMin]! < 0.85 * peakBefore && v[iMin]! < 0.9 * peakAfter) {
        stickingPoint = Math.round(prog(iMin) * 100) / 100;
      }
    }

    // Side-view measurements.
    let depth: number | null = null, torsoAngleBottom: number | null = null, torsoAngleGainEarly: number | null = null;
    let hipShoulderRiseRatio: number | null = null, barDriftMax: number | null = null, torsoShortening: number | null = null;
    if (sideView) {
      const S = main;
      if (lift === "squat") {
        const b = w.bottom;
        // Joint centres: the hip crease sits slightly below the hip joint and the top of the knee above its centre.
        if (Number.isFinite(S.hip[b]!.y) && Number.isFinite(S.knee[b]!.y)) depth = (S.hip[b]!.y - S.knee[b]!.y) / H + 0.02;
      }
      if (lift !== "bench") {
        const ang = (i: number) => torsoAngle(S.shoulder[i]!, S.hip[i]!);
        const a0 = ang(anchor);
        if (Number.isFinite(a0)) {
          torsoAngleBottom = a0;
          const gains = finite(early.map((i) => ang(i) - a0));
          torsoAngleGainEarly = gains.length ? Math.max(0, ...gains) : 0;
        }
        const hipRise = S.hip[anchor]!.y - S.hip[k30]!.y;
        const shRise = S.shoulder[anchor]!.y - S.shoulder[k30]!.y;
        if (Number.isFinite(hipRise) && Number.isFinite(shRise)) {
          const floor = 0.005 * H;
          hipShoulderRiseRatio = hipRise <= floor ? (shRise > floor ? hipRise / shRise : null) : Math.min(3, hipRise / Math.max(shRise, floor));
        }
        const bar = lift === "squat" ? S.shoulder : S.wrist;
        const drifts = finite(idx.map((i) => {
          const heel = S.heel[i]!, toe = S.toe[i]!;
          const midFoot = Number.isFinite(heel.x) && Number.isFinite(toe.x) ? (heel.x + toe.x) / 2 : S.ankle[i]!.x;
          return Math.abs(bar[i]!.x - midFoot) / H;
        }));
        if (drifts.length) barDriftMax = Math.max(...drifts);
        const shortWin = finite((early.length ? early : [anchor]).map((i) => torsoLen[i]!));
        if (shortWin.length && Number.isFinite(torsoRef) && torsoRef > 0) torsoShortening = Math.max(0, 1 - Math.min(...shortWin) / torsoRef);
      } else {
        const xs = finite(idx.map((i) => S.wrist[i]!.x));
        if (xs.length) barDriftMax = (Math.max(...xs) - Math.min(...xs)) / H;
      }
    }

    // Front-view measurements.
    let kneeValgus: number | null = null, elbowFlare: number | null = null, lockoutAsymmetrySec: number | null = null;
    if (view === "front" || view === "45deg") {
      if (lift !== "bench") {
        const vals: number[] = [];
        for (const i of idx) {
          const midX = (L.hip[i]!.x + R.hip[i]!.x) / 2;
          for (const S of [L, R]) {
            const hp = S.hip[i]!, kn = S.knee[i]!, an = S.ankle[i]!;
            if (![hp.x, kn.x, an.x, hp.y, kn.y, an.y, midX].every(Number.isFinite) || an.y - hp.y < 1e-6) continue;
            const lineX = hp.x + (an.x - hp.x) * ((kn.y - hp.y) / (an.y - hp.y));
            vals.push((Math.abs(lineX - midX) - Math.abs(kn.x - midX)) / H);
          }
        }
        if (vals.length) kneeValgus = Math.max(...vals);
      }
      if (lift === "bench") {
        const b = w.bottom;
        const fl = finite([L, R].map((S) => jointAngle(S.elbow[b]!, S.shoulder[b]!, S.hip[b]!)));
        if (fl.length) elbowFlare = fl.reduce((s, x) => s + x, 0) / fl.length;
      }
    }
    if (view === "front") {
      // Time each side reaches 95% of its own rise.
      const sideTime = (S: Series): number => {
        const pts = lift === "squat" ? S.hip : S.wrist;
        const hs = idx.map((i) => -pts[i]!.y / H);
        if (!hs.every(Number.isFinite)) return NaN;
        const target = hs[0]! + 0.95 * (Math.max(...hs) - hs[0]!);
        const j = hs.findIndex((x) => x >= target);
        return j < 0 ? NaN : t[idx[j]!]!;
      };
      const tl = sideTime(L), tr = sideTime(R);
      if (Number.isFinite(tl) && Number.isFinite(tr)) lockoutAsymmetrySec = Math.abs(tl - tr);
    }

    const vs = idx.map((i) => v[i]!);
    const r2 = (x: number | null) => (x === null || !Number.isFinite(x) ? null : Math.round(x * 1000) / 1000);
    return {
      index: k + 1,
      startSec: r2(t[w.es ?? cs]!)!,
      endSec: r2(t[lift === "deadlift" ? (w.ee ?? ce) : ce]!)!,
      concentricSec: r2(conSec)!,
      eccentricSec: w.es !== null && w.ee !== null ? r2(t[w.ee]! - t[w.es]!) : null,
      peakVelocity: r2(Math.max(...vs))!,
      meanVelocity: r2(conSec > 0 ? disp / conSec : 0)!,
      stickingPoint,
      depth: r2(depth),
      torsoAngleBottom: r2(torsoAngleBottom),
      torsoAngleGainEarly: r2(torsoAngleGainEarly),
      hipShoulderRiseRatio: r2(hipShoulderRiseRatio),
      barDriftMax: r2(barDriftMax),
      kneeValgus: r2(kneeValgus),
      elbowFlare: r2(elbowFlare),
      lockoutAsymmetrySec: r2(lockoutAsymmetrySec),
      torsoShortening: r2(torsoShortening),
    };
  });

  const { velocityLoss, rpe } = estimateRpe(lift, reps.map((r) => r.meanVelocity));
  return { ...base, reps, velocityLoss, estimatedRpe: rpe };
}

/**
 * Body proportions from one standing photo (front or side). Returns null ratios for anything
 * that wasn't clearly visible. Notes explain what the proportions usually mean for the lifts.
 */
export function anthropometryFromLandmarks(lms: Landmark[] | null, aspect: number): Omit<Anthropometry, "measuredAt"> {
  const none = { torsoToFemur: null, armToTorso: null, femurToTibia: null, notes: ["No person was found in the photo. Stand fully in frame, facing the camera or side-on."] };
  if (!lms) return none;
  const g = (i: number) => pt(lms, i, aspect);
  const ok = (...ps: P[]) => ps.every((p) => p.v >= VIS_OK && Number.isFinite(p.x));
  const seg = (a: number, b: number, c: number, d: number) => {
    const out: number[] = [];
    if (ok(g(a), g(b))) out.push(dist(g(a), g(b)));
    if (ok(g(c), g(d))) out.push(dist(g(c), g(d)));
    return out.length ? Math.max(...out) : NaN; // max: foreshortening only shrinks
  };
  const ls = g(LM.lShoulder), rs = g(LM.rShoulder), lh = g(LM.lHip), rh = g(LM.rHip);
  let torso = NaN;
  if (ok(ls, lh)) torso = dist(ls, lh);
  if (ok(rs, rh)) torso = Math.max(Number.isFinite(torso) ? torso : 0, dist(rs, rh));
  const femur = seg(LM.lHip, LM.lKnee, LM.rHip, LM.rKnee);
  const tibia = seg(LM.lKnee, LM.lAnkle, LM.rKnee, LM.rAnkle);
  const upper = seg(LM.lShoulder, LM.lElbow, LM.rShoulder, LM.rElbow);
  const fore = seg(LM.lElbow, LM.lWrist, LM.rElbow, LM.rWrist);

  const r = (a: number, b: number) => (Number.isFinite(a) && Number.isFinite(b) && b > 0 ? Math.round((a / b) * 100) / 100 : null);
  const torsoToFemur = r(torso, femur);
  const armToTorso = r(upper + fore, torso);
  const femurToTibia = r(femur, tibia);

  const notes: string[] = [];
  if (torsoToFemur !== null) {
    if (torsoToFemur < 1.05) notes.push("Long femurs relative to your torso: expect more forward lean in the squat (that's normal for you). A wider stance, low-bar position or heeled shoes can help; sumo deadlift may suit you.");
    else if (torsoToFemur > 1.4) notes.push("Long torso relative to your femurs: you can squat quite upright; conventional deadlifts may need a more horizontal back angle at the start.");
    else notes.push("Torso-to-femur ratio is in the typical range, so squat lean and deadlift back angle should look textbook.");
  }
  if (armToTorso !== null) {
    if (armToTorso > 1.2) notes.push("Long arms: an advantage in the deadlift (shorter pull); the bench press has a longer range of motion, so lockout strength matters more.");
    else if (armToTorso < 0.95) notes.push("Short arms: a short bench press stroke is in your favour; in the deadlift you may start with hips lower, and sumo can help.");
  }
  if (femurToTibia !== null && femurToTibia > 1.15) notes.push("Femurs long compared with shins: ankle mobility and heeled shoes matter more for squat depth.");
  if (torsoToFemur === null && armToTorso === null) notes.push("Couldn't see enough of the body to measure proportions. Use a full-body photo in good light.");
  notes.push("Proportions from a single 2D photo are approximate (±5-10%).");
  return { torsoToFemur, armToTorso, femurToTibia, notes };
}
