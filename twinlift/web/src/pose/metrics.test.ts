import { describe, expect, it } from "vitest";
import { buildFormReport } from "../../../shared/form";
import {
  anthropometryFromLandmarks, computeFormMetrics, detectView, estimateRpe, fillGaps, segmentReps,
} from "./metrics";
import { smoothFrames } from "./smoothing";
import type { Landmark, PoseFrame } from "./types";

/* ------------------------------------------------------------------ */
/* A tiny 2D stick-figure generator (side view, lifter facing +x).     */
/* Units: image heights. Segment lengths ~ an adult in a portrait clip */
/* ------------------------------------------------------------------ */

const SHIN = 0.2, FEMUR = 0.2, TORSO = 0.25, UPPER = 0.14, FORE = 0.12;
const rad = (d: number) => (d * Math.PI) / 180;

interface Pose {
  shin: number; // shin angle from vertical, deg (forward)
  thigh: number; // thigh angle from vertical, deg (90 = parallel)
  torso: number; // torso lean from vertical, deg
  torsoScale?: number; // <1 = trunk rounding (shorter shoulder-hip line)
  armDown?: boolean; // deadlift: arms hang to the bar
}

type XY = { x: number; y: number };

function skeleton(p: Pose, aspect: number, opts: { view?: "side" | "front" } = {}): Landmark[] {
  const ankle: XY = { x: 0.35, y: 0.92 };
  const knee = { x: ankle.x + SHIN * Math.sin(rad(p.shin)), y: ankle.y - SHIN * Math.cos(rad(p.shin)) };
  const hip = { x: knee.x - FEMUR * Math.sin(rad(p.thigh)), y: knee.y - FEMUR * Math.cos(rad(p.thigh)) };
  const tl = TORSO * (p.torsoScale ?? 1);
  const shoulder = { x: hip.x + tl * Math.sin(rad(p.torso)), y: hip.y - tl * Math.cos(rad(p.torso)) };
  const elbow = p.armDown ? { x: shoulder.x, y: shoulder.y + UPPER } : { x: shoulder.x - 0.05, y: shoulder.y + 0.06 };
  const wrist = p.armDown ? { x: shoulder.x, y: shoulder.y + UPPER + FORE } : { x: shoulder.x - 0.02, y: shoulder.y - 0.01 };
  const heel = { x: ankle.x - 0.03, y: ankle.y + 0.02 };
  const toe = { x: ankle.x + 0.12, y: ankle.y + 0.02 };
  const nose = { x: shoulder.x + 0.03, y: shoulder.y - 0.1 };

  const lms: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0.1 }));
  const put = (i: number, q: XY, vis: number, dx = 0) => { lms[i] = { x: (q.x + dx) / aspect, y: q.y, z: 0, visibility: vis }; };
  const front = opts.view === "front";
  // Left side faces the camera; in a front view the right side is offset sideways and visible too.
  const pairs: [number, number, XY][] = [
    [11, 12, shoulder], [13, 14, elbow], [15, 16, wrist], [23, 24, hip], [25, 26, knee], [27, 28, ankle], [29, 30, heel], [31, 32, toe],
  ];
  for (const [l, r, q] of pairs) {
    if (front) {
      const half = l === 11 || l === 13 || l === 15 ? 0.09 : 0.06;
      put(l, q, 0.95, half);
      put(r, q, 0.95, -half);
    } else {
      put(l, q, 0.95);
      put(r, q, 0.15);
    }
  }
  put(0, nose, 0.9);
  return lms;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (t: number) => t * t * (3 - 2 * t);

interface RepSpec {
  descent: number; // s
  ascent: number; // s
  /** Map normalised ascent time -> ascent progress 0..1 (default smoothstep). */
  profile?: (tau: number) => number;
  /** Extra torso lean as a function of ascent progress (deg). */
  torsoBump?: (p: number) => number;
  /** Trunk shortening at the bottom (0..1). */
  rounding?: number;
}

const SQ_TOP: Pose = { shin: 2, thigh: 3, torso: 5 };
const SQ_BOTTOM: Pose = { shin: 35, thigh: 100, torso: 40 };

function squatFrames(reps: RepSpec[], fps = 30, aspect = 1, view: "side" | "front" = "side"): PoseFrame[] {
  const frames: PoseFrame[] = [];
  let t = 0;
  const push = (p: Pose) => { frames.push({ t, landmarks: skeleton(p, aspect, { view }) }); t += 1 / fps; };
  const at = (s: number, extraTorso = 0, rounding = 0): Pose => ({
    shin: lerp(SQ_TOP.shin, SQ_BOTTOM.shin, s),
    thigh: lerp(SQ_TOP.thigh, SQ_BOTTOM.thigh, s),
    torso: lerp(SQ_TOP.torso, SQ_BOTTOM.torso, s) + extraTorso,
    torsoScale: 1 - rounding * s,
  });
  for (let i = 0; i < 15; i++) push(at(0));
  for (const r of reps) {
    const nd = Math.round(r.descent * fps), na = Math.round(r.ascent * fps);
    for (let i = 0; i < nd; i++) push(at(smoothstep(i / nd), 0, r.rounding ?? 0));
    for (let i = 0; i < 4; i++) push(at(1, 0, r.rounding ?? 0));
    for (let i = 0; i <= na; i++) {
      const p = (r.profile ?? smoothstep)(i / na);
      push(at(1 - p, r.torsoBump?.(p) ?? 0, r.rounding ?? 0));
    }
    for (let i = 0; i < 15; i++) push(at(0));
  }
  return frames;
}

/** Ascent with a clear slow-down: velocity dips to 20% around normalised time `at`. */
function stickingProfile(at: number) {
  const N = 400;
  const vel = (tau: number) => Math.sqrt(Math.sin(Math.PI * tau)) * (1 - 0.8 * Math.exp(-(((tau - at) / 0.08) ** 2)));
  const cum: number[] = [0];
  for (let i = 1; i <= N; i++) cum.push(cum[i - 1]! + vel(i / N) / N);
  const total = cum[N]!;
  return (tau: number) => cum[Math.round(Math.min(1, Math.max(0, tau)) * N)]! / total;
}

const clean: RepSpec = { descent: 1.2, ascent: 1.0 };

describe("segmentReps / computeFormMetrics (squat, side view)", () => {
  it("finds three reps with sensible timings, depth and view", () => {
    const m = computeFormMetrics(squatFrames([clean, clean, clean]), { lift: "squat", fps: 30, aspect: 1 });
    expect(m.view).toBe("side");
    expect(m.reps).toHaveLength(3);
    expect(m.trackingQuality).toBeGreaterThan(0.9);
    for (const r of m.reps) {
      expect(r.concentricSec).toBeGreaterThan(0.55);
      expect(r.concentricSec).toBeLessThan(1.2);
      expect(r.eccentricSec).not.toBeNull();
      expect(r.eccentricSec!).toBeGreaterThan(0.7);
      expect(r.depth!).toBeGreaterThan(0); // thigh 100° = below parallel
      expect(r.hipShoulderRiseRatio!).toBeLessThan(1.35);
      expect(r.torsoAngleGainEarly!).toBeLessThan(3);
      expect(r.meanVelocity).toBeGreaterThan(0);
      expect(r.kneeValgus).toBeNull(); // front-only metric
    }
    expect(m.velocityLoss!).toBeLessThan(0.1);
  });

  it("is independent of the video aspect ratio", () => {
    const a = computeFormMetrics(squatFrames([clean, clean], 30, 1), { lift: "squat", fps: 30, aspect: 1 });
    const b = computeFormMetrics(squatFrames([clean, clean], 30, 9 / 16), { lift: "squat", fps: 30, aspect: 9 / 16 });
    expect(b.reps).toHaveLength(2);
    expect(b.reps[0]!.torsoAngleBottom!).toBeCloseTo(a.reps[0]!.torsoAngleBottom!, 1);
    expect(b.reps[0]!.depth!).toBeCloseTo(a.reps[0]!.depth!, 3);
  });

  it("hips shooting up + chest dropping is measured and drives a root-cause report", () => {
    // Fast drive out of the hole (linear profile) while the chest pitches forward early.
    const bad: RepSpec = { ...clean, profile: (tau) => tau, torsoBump: (p) => 25 * Math.sin(Math.PI * Math.min(1, p / 0.4)) };
    const m = computeFormMetrics(squatFrames([bad, bad, bad]), { lift: "squat", fps: 30, aspect: 1 });
    expect(m.reps).toHaveLength(3);
    for (const r of m.reps) {
      expect(r.torsoAngleGainEarly!).toBeGreaterThan(8);
      expect(r.hipShoulderRiseRatio!).toBeGreaterThan(1.35);
    }
    const report = buildFormReport(m);
    const top = report.findings.find((f) => f.kind === "root_cause")!;
    expect(["bracing_loss", "quad_weakness"]).toContain(top.id);
  });

  it("locates the sticking point", () => {
    const rep: RepSpec = { descent: 1.2, ascent: 1.6, profile: stickingProfile(0.45) };
    const m = computeFormMetrics(squatFrames([rep, rep]), { lift: "squat", fps: 30, aspect: 1 });
    expect(m.reps).toHaveLength(2);
    for (const r of m.reps) {
      expect(r.stickingPoint).not.toBeNull();
      expect(r.stickingPoint!).toBeGreaterThan(0.25);
      expect(r.stickingPoint!).toBeLessThan(0.7);
    }
    // A smooth ascent has no sticking point.
    const smooth = computeFormMetrics(squatFrames([clean]), { lift: "squat", fps: 30, aspect: 1 });
    expect(smooth.reps[0]!.stickingPoint).toBeNull();
  });

  it("measures trunk rounding at the bottom", () => {
    const m = computeFormMetrics(squatFrames([{ ...clean, rounding: 0.12 }]), { lift: "squat", fps: 30, aspect: 1 });
    expect(m.reps[0]!.torsoShortening!).toBeGreaterThan(0.08);
  });

  it("slowing reps -> velocity loss and a high estimated RPE", () => {
    const reps = [0.8, 1.0, 1.4, 2.2].map((a) => ({ descent: 1.2, ascent: a }));
    const m = computeFormMetrics(squatFrames(reps), { lift: "squat", fps: 30, aspect: 1 });
    expect(m.reps).toHaveLength(4);
    expect(m.velocityLoss!).toBeGreaterThan(0.5);
    expect(m.estimatedRpe!).toBeGreaterThanOrEqual(8.5);
    const easy = computeFormMetrics(squatFrames([clean, clean, clean]), { lift: "squat", fps: 30, aspect: 1 });
    expect(easy.estimatedRpe!).toBeLessThan(m.estimatedRpe!);
  });

  it("survives smoothing and dropped frames", () => {
    const frames = squatFrames([clean, clean]).map((f, i) => (i % 9 === 4 ? { t: f.t, landmarks: null } : f));
    const m = computeFormMetrics(smoothFrames(frames), { lift: "squat", fps: 30, aspect: 1 });
    expect(m.reps).toHaveLength(2);
    expect(m.trackingQuality).toBeLessThan(0.95);
  });
});

describe("front view", () => {
  it("detects the camera angle and measures knee cave + asymmetry instead of side metrics", () => {
    const frames = squatFrames([clean, clean], 30, 1, "front");
    expect(detectView(frames, 1)).toBe("front");
    // Push the knees inward during the ascent.
    for (const f of frames) {
      const lms = f.landmarks!;
      const hipMid = (lms[23]!.x + lms[24]!.x) / 2;
      const bend = Math.max(0, lms[25]!.y - 0.75); // only when squatting
      lms[25] = { ...lms[25]!, x: lms[25]!.x - Math.sign(lms[25]!.x - hipMid) * bend * 0.8 };
      lms[26] = { ...lms[26]!, x: lms[26]!.x - Math.sign(lms[26]!.x - hipMid) * bend * 0.8 };
    }
    const m = computeFormMetrics(frames, { lift: "squat", fps: 30, aspect: 1 });
    expect(m.view).toBe("front");
    expect(m.reps.length).toBeGreaterThanOrEqual(1);
    const r = m.reps[0]!;
    expect(r.torsoAngleGainEarly).toBeNull();
    expect(r.depth).toBeNull();
    expect(r.kneeValgus).not.toBeNull();
    expect(r.lockoutAsymmetrySec).not.toBeNull();
    expect(r.lockoutAsymmetrySec!).toBeLessThan(0.05);
  });
});

describe("deadlift", () => {
  const DL_FLOOR: Pose = { shin: 18, thigh: 70, torso: 60, armDown: true };
  const DL_TOP: Pose = { shin: 0, thigh: 0, torso: 0, armDown: true };
  function pull(rounding: number, n = 2): PoseFrame[] {
    const frames: PoseFrame[] = [];
    let t = 0;
    const push = (p: Pose) => { frames.push({ t, landmarks: skeleton(p, 1) }); t += 1 / 30; };
    const at = (s: number, round: number): Pose => ({
      shin: lerp(DL_FLOOR.shin, DL_TOP.shin, s), thigh: lerp(DL_FLOOR.thigh, DL_TOP.thigh, s),
      torso: lerp(DL_FLOOR.torso, DL_TOP.torso, s), torsoScale: 1 - round, armDown: true,
    });
    for (let r = 0; r < n; r++) {
      for (let i = 0; i < 20; i++) push(at(0, i < 10 ? 0 : rounding * ((i - 10) / 10))); // set up, then round as it breaks
      for (let i = 0; i <= 36; i++) { const s = smoothstep(i / 36); push(at(s, rounding * (1 - s))); }
      for (let i = 0; i < 10; i++) push(at(1, 0));
      for (let i = 0; i <= 30; i++) push(at(1 - smoothstep(i / 30), 0));
    }
    for (let i = 0; i < 10; i++) push(at(0, 0));
    return frames;
  }

  it("segments pulls that start from the floor and flags trunk rounding at liftoff", () => {
    const m = computeFormMetrics(pull(0.1), { lift: "deadlift", fps: 30, aspect: 1 });
    expect(m.reps).toHaveLength(2);
    expect(m.reps[0]!.torsoShortening!).toBeGreaterThan(0.06);
    expect(m.reps[0]!.eccentricSec).not.toBeNull();
    const cleanPull = computeFormMetrics(pull(0), { lift: "deadlift", fps: 30, aspect: 1 });
    expect(cleanPull.reps[0]!.torsoShortening!).toBeLessThan(0.02);
    expect(buildFormReport(m).findings.find((f) => f.kind === "root_cause")!.id).toBe("bracing_loss");
  });
});

describe("helpers", () => {
  it("segmentReps ignores tiny movement", () => {
    expect(segmentReps([0, 0.01, 0.02, 0.01, 0], "squat")).toEqual([]);
  });
  it("fillGaps interpolates short gaps only", () => {
    expect(fillGaps([0, NaN, 2])).toEqual([0, 1, 2]);
    const long = fillGaps([0, ...Array(10).fill(NaN), 1], 6);
    expect(Number.isNaN(long[3]!)).toBe(true);
  });
  it("estimateRpe from a single fast rep is moderate, from a grinder is ~10", () => {
    expect(estimateRpe("squat", [0.4]).rpe!).toBeLessThanOrEqual(6);
    expect(estimateRpe("squat", [0.17]).rpe).toBe(10);
    expect(estimateRpe("bench", [0.3, 0.15]).velocityLoss).toBeCloseTo(0.5, 2);
  });
  it("anthropometry flags long femurs", () => {
    const lms = skeleton({ shin: 0, thigh: 0, torso: 0 }, 1, { view: "front" });
    const normal = anthropometryFromLandmarks(lms, 1);
    expect(normal.torsoToFemur).toBeCloseTo(TORSO / FEMUR, 1);
    // Lengthen the femurs: move knees and below down... simpler: shorten the torso.
    const short = lms.map((l, i) => (i === 11 || i === 12 ? { ...l, y: l.y + 0.06 } : l));
    const a = anthropometryFromLandmarks(short, 1);
    expect(a.torsoToFemur!).toBeLessThan(1.05);
    expect(a.notes.join(" ")).toMatch(/Long femurs/);
    expect(anthropometryFromLandmarks(null, 1).torsoToFemur).toBeNull();
  });
});
