/**
 * Form-check rule tables. Read this file top to bottom to see exactly how TwinLift reasons.
 *
 * The engine works in two layers, like a coach does:
 *
 *   1. SYMPTOMS: things we can actually measure on a 2D phone video
 *      ("hips rose 1.8x faster than the shoulders off the bottom of rep 3").
 *      Each symptom rule says which lift, which camera views it can be trusted from,
 *      which measurement it reads, and the threshold.
 *
 *   2. ROOT CAUSES: the deeper reason that produces those symptoms
 *      ("trunk stiffness / bracing breaks under load"). Each root cause lists the symptoms
 *      that are evidence for it and how strong that evidence is (a weight 0..1).
 *      Confidence is combined with a "noisy-OR": every piece of evidence can on its own
 *      raise the probability, and more independent evidence raises it further.
 *
 * Honesty rule: a camera cannot see intra-abdominal pressure, muscle activation or the spine
 * itself. Root causes such as "bracing" are INFERRED from movement signatures that coaches
 * associate with them. The text says so.
 *
 * Thresholds are starting points chosen from coaching practice and common biomechanics
 * reference ranges, expressed in TwinLift's units:
 *   - distances are fractions of body height (0.05 = 5% of height, ~8-9 cm for most adults)
 *   - angles are degrees, times are seconds, velocities are body heights per second.
 */
import type { CameraView, MainLift, RepMetrics } from "../types";

/* ------------------------------------------------------------------ */
/* Symptoms                                                            */
/* ------------------------------------------------------------------ */

/** Which numeric field a symptom reads. "velocityLoss" is set-level, the rest are per rep. */
export type MetricKey =
  | Exclude<keyof RepMetrics, "index" | "startSec" | "endSec">
  | "velocityLoss";

export type AnthroFlag = "longFemurs" | "longTorso" | "longArms" | "shortArms";

export interface SymptomRule {
  id: string;
  lift: MainLift;
  title: string;
  /** Camera views where this measurement means something. */
  views: CameraView[];
  metric: MetricKey;
  /**
   * ">"  : triggers when value > threshold; strength grows until `saturate`.
   * "<"  : triggers when value < threshold; strength grows until `saturate` (smaller).
   * "in" : triggers when value lies within [threshold, saturate] (used for sticking regions).
   */
  op: ">" | "<" | "in";
  threshold: number;
  saturate: number;
  /** Optional: body proportions that make this pattern normal, so the threshold moves. */
  anthro?: { flag: AnthroFlag; shift: number; note: string };
  /** Builds the evidence sentence. `v` is the worst value, `reps` are 1-based rep numbers. */
  describe: (v: number, reps: number[]) => string;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const deg = (v: number) => `${Math.round(v)}°`;
const sec = (v: number) => `${v.toFixed(2)} s`;
const repList = (reps: number[]) =>
  reps.length === 0 ? "" : reps.length === 1 ? `rep ${reps[0]}` : `reps ${reps.join(", ")}`;

const SIDE: CameraView[] = ["side", "45deg"];
const FRONT: CameraView[] = ["front", "45deg"];
const ANY: CameraView[] = ["side", "front", "45deg", "unknown"];

export const SYMPTOMS: SymptomRule[] = [
  /* ---------------- Squat ---------------- */
  {
    id: "sq_hips_shoot", lift: "squat", title: "Hips rise before the chest out of the hole",
    views: SIDE, metric: "hipShoulderRiseRatio", op: ">", threshold: 1.35, saturate: 2.2,
    describe: (v, r) => `Hips rose ${v.toFixed(1)}x faster than the shoulders in the first 30% of the ascent (${repList(r)}).`,
  },
  {
    id: "sq_torso_collapse", lift: "squat", title: "Torso pitches forward early in the ascent",
    views: SIDE, metric: "torsoAngleGainEarly", op: ">", threshold: 8, saturate: 20,
    anthro: { flag: "longFemurs", shift: 5, note: "Threshold raised 5° because your femurs are long relative to your torso, so some extra lean is normal for you." },
    describe: (v, r) => `Torso angle increased by ${deg(v)} just after the bottom (${repList(r)}).`,
  },
  {
    id: "sq_bar_forward", lift: "squat", title: "Bar drifts forward of mid-foot",
    views: SIDE, metric: "barDriftMax", op: ">", threshold: 0.05, saturate: 0.12,
    anthro: { flag: "longFemurs", shift: 0.015, note: "Allowed a little more drift for long femurs." },
    describe: (v, r) => `Bar moved up to ${pct(v)} of your height in front of mid-foot (${repList(r)}).`,
  },
  {
    id: "sq_spine_flex", lift: "squat", title: "Trunk shortens at the bottom (lumbar flexion proxy)",
    views: SIDE, metric: "torsoShortening", op: ">", threshold: 0.06, saturate: 0.14,
    describe: (v, r) => `Shoulder-to-hip distance shrank by ${pct(v)} at the bottom (${repList(r)}), a sign the trunk is rounding.`,
  },
  {
    id: "sq_shallow", lift: "squat", title: "Depth above parallel",
    views: SIDE, metric: "depth", op: "<", threshold: 0, saturate: -0.06,
    describe: (v, r) => `Hip stayed ${pct(-v)} of your height above the knee at the bottom (${repList(r)}).`,
  },
  {
    id: "sq_stick_low", lift: "squat", title: "Slowest right out of the hole",
    views: ANY, metric: "stickingPoint", op: "in", threshold: 0, saturate: 0.2,
    describe: (v, r) => `Bar speed bottomed out ${pct(v)} of the way up (${repList(r)}): the hole itself is the hard part.`,
  },
  {
    id: "sq_stick_mid", lift: "squat", title: "Sticking point just above parallel",
    views: ANY, metric: "stickingPoint", op: "in", threshold: 0.2, saturate: 0.6,
    describe: (v, r) => `Slowest point was ${pct(v)} of the way up (${repList(r)}), the classic just-above-parallel sticking region.`,
  },
  {
    id: "sq_stick_high", lift: "squat", title: "Slow finish / lockout",
    views: ANY, metric: "stickingPoint", op: "in", threshold: 0.6, saturate: 1,
    describe: (v, r) => `Slowest point was ${pct(v)} of the way up (${repList(r)}), late in the lift.`,
  },
  {
    id: "sq_valgus", lift: "squat", title: "Knees travel inward",
    views: FRONT, metric: "kneeValgus", op: ">", threshold: 0.025, saturate: 0.06,
    describe: (v, r) => `Knee moved ${pct(v)} of your height inside the hip-ankle line (${repList(r)}).`,
  },
  {
    id: "sq_asym", lift: "squat", title: "One hip finishes before the other",
    views: ["front"], metric: "lockoutAsymmetrySec", op: ">", threshold: 0.12, saturate: 0.3,
    describe: (v, r) => `Left and right sides locked out ${sec(v)} apart (${repList(r)}).`,
  },
  {
    id: "sq_rushed_descent", lift: "squat", title: "Very fast descent",
    views: ANY, metric: "eccentricSec", op: "<", threshold: 0.7, saturate: 0.35,
    describe: (v, r) => `Descent took only ${sec(v)} (${repList(r)}).`,
  },
  {
    id: "sq_speed_collapse", lift: "squat", title: "Bar speed collapses across the set",
    views: ANY, metric: "velocityLoss", op: ">", threshold: 0.35, saturate: 0.6,
    describe: (v) => `Average rep speed dropped ${pct(v)} from the fastest rep to the last.`,
  },

  /* ---------------- Bench ---------------- */
  {
    id: "bn_stick_chest", lift: "bench", title: "Slowest just off the chest",
    views: ANY, metric: "stickingPoint", op: "in", threshold: 0, saturate: 0.25,
    describe: (v, r) => `Bar speed bottomed out ${pct(v)} of the way up (${repList(r)}), right off the chest.`,
  },
  {
    id: "bn_stick_mid", lift: "bench", title: "Sticking point mid-range",
    views: ANY, metric: "stickingPoint", op: "in", threshold: 0.25, saturate: 0.6,
    describe: (v, r) => `Slowest point was ${pct(v)} of the way up (${repList(r)}).`,
  },
  {
    id: "bn_stick_lockout", lift: "bench", title: "Slow lockout",
    views: ANY, metric: "stickingPoint", op: "in", threshold: 0.6, saturate: 1,
    describe: (v, r) => `Slowest point was ${pct(v)} of the way up (${repList(r)}), near lockout.`,
  },
  {
    id: "bn_bar_path", lift: "bench", title: "Bar path wanders a lot horizontally",
    views: SIDE, metric: "barDriftMax", op: ">", threshold: 0.1, saturate: 0.18,
    anthro: { flag: "longArms", shift: 0.02, note: "Allowed more horizontal travel because your arms are long." },
    describe: (v, r) => `Bar travelled ${pct(v)} of your height horizontally during the press (${repList(r)}).`,
  },
  {
    id: "bn_elbow_flare", lift: "bench", title: "Elbows flared wide at the chest",
    views: FRONT, metric: "elbowFlare", op: ">", threshold: 75, saturate: 90,
    describe: (v, r) => `Upper arm was ${deg(v)} from the torso at the bottom (${repList(r)}).`,
  },
  {
    id: "bn_asym", lift: "bench", title: "One arm locks out before the other",
    views: ["front"], metric: "lockoutAsymmetrySec", op: ">", threshold: 0.1, saturate: 0.25,
    describe: (v, r) => `Arms locked out ${sec(v)} apart (${repList(r)}).`,
  },
  {
    id: "bn_fast_ecc", lift: "bench", title: "Bar drops fast to the chest",
    views: ANY, metric: "eccentricSec", op: "<", threshold: 0.5, saturate: 0.25,
    describe: (v, r) => `Lowering took only ${sec(v)} (${repList(r)}).`,
  },
  {
    id: "bn_speed_collapse", lift: "bench", title: "Bar speed collapses across the set",
    views: ANY, metric: "velocityLoss", op: ">", threshold: 0.35, saturate: 0.6,
    describe: (v) => `Average rep speed dropped ${pct(v)} from the fastest rep to the last.`,
  },

  /* ---------------- Deadlift ---------------- */
  {
    id: "dl_spine_flex", lift: "deadlift", title: "Back rounds as the bar breaks the floor",
    views: SIDE, metric: "torsoShortening", op: ">", threshold: 0.05, saturate: 0.12,
    describe: (v, r) => `Shoulder-to-hip distance shrank by ${pct(v)} at liftoff (${repList(r)}).`,
  },
  {
    id: "dl_hips_shoot", lift: "deadlift", title: "Hips rise before the bar moves much",
    views: SIDE, metric: "hipShoulderRiseRatio", op: ">", threshold: 1.4, saturate: 2.4,
    describe: (v, r) => `Hips rose ${v.toFixed(1)}x faster than the shoulders off the floor (${repList(r)}).`,
  },
  {
    id: "dl_chest_drop", lift: "deadlift", title: "Chest drops during the first pull",
    views: SIDE, metric: "torsoAngleGainEarly", op: ">", threshold: 8, saturate: 20,
    anthro: { flag: "longTorso", shift: 3, note: "Threshold raised a little because your torso is long relative to your legs." },
    describe: (v, r) => `Back angle got ${deg(v)} more horizontal in the first 30% of the pull (${repList(r)}).`,
  },
  {
    id: "dl_bar_away", lift: "deadlift", title: "Bar drifts away from the legs",
    views: SIDE, metric: "barDriftMax", op: ">", threshold: 0.05, saturate: 0.1,
    describe: (v, r) => `Bar moved up to ${pct(v)} of your height away from mid-foot (${repList(r)}).`,
  },
  {
    id: "dl_stick_floor", lift: "deadlift", title: "Slow off the floor",
    views: ANY, metric: "stickingPoint", op: "in", threshold: 0, saturate: 0.3,
    describe: (v, r) => `Slowest point was ${pct(v)} of the way up (${repList(r)}), near the floor.`,
  },
  {
    id: "dl_stick_knee", lift: "deadlift", title: "Slow as the bar passes the knee",
    views: ANY, metric: "stickingPoint", op: "in", threshold: 0.3, saturate: 0.6,
    describe: (v, r) => `Slowest point was ${pct(v)} of the way up (${repList(r)}), around the knees.`,
  },
  {
    id: "dl_stick_lockout", lift: "deadlift", title: "Slow lockout",
    views: ANY, metric: "stickingPoint", op: "in", threshold: 0.6, saturate: 1,
    describe: (v, r) => `Slowest point was ${pct(v)} of the way up (${repList(r)}), above the knees.`,
  },
  {
    id: "dl_asym", lift: "deadlift", title: "Hips shift / one side finishes first",
    views: ["front"], metric: "lockoutAsymmetrySec", op: ">", threshold: 0.12, saturate: 0.3,
    describe: (v, r) => `Left and right sides locked out ${sec(v)} apart (${repList(r)}).`,
  },
  {
    id: "dl_speed_collapse", lift: "deadlift", title: "Bar speed collapses across the set",
    views: ANY, metric: "velocityLoss", op: ">", threshold: 0.35, saturate: 0.6,
    describe: (v) => `Average rep speed dropped ${pct(v)} from the fastest rep to the last.`,
  },
];

/* ------------------------------------------------------------------ */
/* Root causes                                                          */
/* ------------------------------------------------------------------ */

export interface RootCauseRule {
  id: string;
  title: string;
  /** Lifts this cause applies to. */
  lifts: MainLift[];
  /** symptom id -> evidence weight 0..1 */
  evidence: Record<string, number>;
  /** Plain explanation shown as `why`. Keep the honesty rule in mind. */
  why: string;
  /** Cues: internal (what to feel) and external (what to do to the bar/floor). */
  cues: string[];
  /** Muscle groups / qualities this points to. */
  weakPoints: string[];
}

export const ROOT_CAUSES: RootCauseRule[] = [
  {
    id: "bracing_loss",
    title: "Trunk stiffness (bracing) breaks down under load",
    lifts: ["squat", "deadlift", "bench"],
    evidence: {
      sq_torso_collapse: 0.7, sq_spine_flex: 0.6, sq_hips_shoot: 0.45, sq_bar_forward: 0.3,
      sq_speed_collapse: 0.25, sq_asym: 0.25, sq_rushed_descent: 0.2,
      dl_spine_flex: 0.8, dl_chest_drop: 0.5, dl_hips_shoot: 0.35, dl_asym: 0.25, dl_speed_collapse: 0.2,
      bn_fast_ecc: 0.25, bn_asym: 0.15,
    },
    why:
      "Your torso changes shape or angle at the exact moment the load is highest (bottom of the squat, " +
      "liftoff of the pull). A camera can't measure abdominal pressure, but this pattern is the typical " +
      "signature of a brace that is set too late, too shallow (chest breath instead of a 360° belly breath), " +
      "or lost during the descent. When the trunk softens, force from the legs leaks out, the hips and chest " +
      "stop moving together, and side-to-side shifts appear. Fixing the brace usually fixes the downstream symptoms.",
    cues: [
      "Breathe in through the nose into your belly, sides and lower back (360°), not your chest, then lock it before you unrack / before you pull the slack out.",
      "Push your belly out into the belt in every direction and keep that pressure until the rep is finished.",
      "Re-brace between reps at the top; never take a new breath at the bottom.",
      "Squat: 'chest and hips rise together'. Deadlift: 'push the floor away, keep the chest proud'.",
    ],
    weakPoints: ["Trunk / bracing", "Spinal erectors"],
  },
  {
    id: "quad_weakness",
    title: "Quads are the limiting muscle",
    lifts: ["squat", "deadlift"],
    evidence: {
      sq_hips_shoot: 0.6, sq_stick_mid: 0.45, sq_stick_low: 0.4, sq_torso_collapse: 0.35,
      dl_stick_floor: 0.6, dl_hips_shoot: 0.45,
    },
    why:
      "When the knees can't keep extending, the body moves the work to the hips: the hips rise or travel back " +
      "while the knees straighten early, turning the lift into a good-morning (squat) or a stiff-leg pull " +
      "(deadlift). Being slowest out of the hole or off the floor, where knee extension demand is highest, points the same way.",
    cues: [
      "Squat: drive your upper back into the bar and 'knees forward' out of the hole.",
      "Deadlift: 'leg press the floor away' for the first few inches before you think about hips.",
    ],
    weakPoints: ["Quadriceps"],
  },
  {
    id: "posterior_chain_weakness",
    title: "Glutes / hamstrings / erectors limit the top half",
    lifts: ["squat", "deadlift"],
    evidence: {
      sq_stick_high: 0.5, sq_spine_flex: 0.15,
      dl_stick_lockout: 0.6, dl_stick_knee: 0.45, dl_spine_flex: 0.25,
    },
    why:
      "Your slowest point is in the range where the hips do most of the work (above the knee in the pull, " +
      "the second half of the squat). That usually means hip extensor strength, not technique, is what fails first.",
    cues: [
      "Deadlift: once the bar passes the knees, 'hips through to the bar' and squeeze the glutes, don't lean back.",
      "Squat: 'drive the hips forward under the bar' in the second half.",
    ],
    weakPoints: ["Glutes", "Hamstrings", "Spinal erectors"],
  },
  {
    id: "upper_back_position",
    title: "Upper back loses position under the bar",
    lifts: ["squat"],
    evidence: { sq_torso_collapse: 0.4, sq_bar_forward: 0.55, sq_spine_flex: 0.2 },
    why:
      "The bar travelling forward and the chest dropping together points to the upper back rounding under the bar. " +
      "That moves the bar in front of mid-foot and makes every rep a front-loaded good-morning.",
    cues: [
      "Pull the bar into your back with your lats ('bend the bar over your traps') before you unrack.",
      "Elbows under the bar, not flared back.",
    ],
    weakPoints: ["Upper back", "Lats"],
  },
  {
    id: "lat_disengagement",
    title: "Lats aren't holding the bar where it should be",
    lifts: ["deadlift", "bench"],
    evidence: {
      dl_bar_away: 0.8, dl_stick_floor: 0.2, dl_hips_shoot: 0.15,
      bn_bar_path: 0.6, bn_elbow_flare: 0.5, bn_stick_chest: 0.25,
    },
    why:
      "In the deadlift the lats keep the bar against the legs; without them the bar swings forward and the " +
      "lever arm on your back grows. In the bench the lats help you lower and drive the bar along a consistent " +
      "path; when they relax the elbows flare early and the bar wanders.",
    cues: [
      "Deadlift: 'protect your armpits' / 'push the bar into your legs' and pull the slack out before it leaves the floor.",
      "Bench: 'bend the bar' and pull it down to your chest with your back, elbows slightly tucked.",
    ],
    weakPoints: ["Lats", "Upper back"],
  },
  {
    id: "setup_wedge",
    title: "Start position / slack not set before the pull",
    lifts: ["deadlift"],
    evidence: { dl_hips_shoot: 0.5, dl_spine_flex: 0.3, dl_bar_away: 0.3, dl_chest_drop: 0.3 },
    why:
      "If the hips drop too low or the slack isn't pulled out, the first thing that happens when you pull is the " +
      "body re-arranging itself (hips rise, chest drops) before the bar moves. That wastes force and puts the back in a worse position.",
    cues: [
      "Wedge in: pull yourself down to the bar, take the slack out until the plates click, then push.",
      "Set the hips where they naturally land when the bar is tight, not lower.",
    ],
    weakPoints: ["Setup"],
  },
  {
    id: "hip_control",
    title: "Hip and foot control (knees cave or hips shift)",
    lifts: ["squat", "deadlift"],
    evidence: { sq_valgus: 0.8, sq_asym: 0.35, dl_asym: 0.35 },
    why:
      "Knees travelling inward or one hip finishing first usually comes from weak hip abductors/adductors, " +
      "losing the tripod foot, or (often) the trunk softening so the pelvis can shift. The side-to-side " +
      "difference is the symptom; fix the foot and trunk and it usually disappears.",
    cues: ["Grip the floor with big toe, little toe and heel; 'spread the floor' with your feet.", "Knees track over the toes all the way up."],
    weakPoints: ["Glute medius", "Adductors"],
  },
  {
    id: "mobility_depth",
    title: "Mobility or stance limits depth",
    lifts: ["squat"],
    evidence: { sq_shallow: 0.6, sq_spine_flex: 0.3 },
    why:
      "Cutting depth and rounding at the bottom often means the ankles or hips run out of range in your current " +
      "stance, so the pelvis tucks to get lower. A small stance or footwear change often fixes it faster than stretching.",
    cues: ["Try a slightly wider stance with toes out 15-30°, or heeled shoes.", "Sit 'between' your hips, not back onto your heels."],
    weakPoints: ["Ankle / hip mobility"],
  },
  {
    id: "pec_off_chest",
    title: "Pecs / front delts limit the bottom of the press",
    lifts: ["bench"],
    evidence: { bn_stick_chest: 0.7, bn_fast_ecc: 0.2 },
    why: "You are slowest right off the chest, where the pecs and front delts produce most of the force.",
    cues: ["Lower under control and 'drive the bar back toward your face' off the chest.", "Keep leg drive on before the bar touches."],
    weakPoints: ["Pecs", "Front delts"],
  },
  {
    id: "triceps_lockout",
    title: "Triceps limit the top of the press",
    lifts: ["bench"],
    evidence: { bn_stick_lockout: 0.8, bn_stick_mid: 0.3, bn_elbow_flare: 0.15 },
    why: "Your slowest point is in the top half of the press, where elbow extension (triceps) does most of the work.",
    cues: ["'Push yourself away from the bar' and finish with the elbows, not the shoulders."],
    weakPoints: ["Triceps"],
  },
  {
    id: "bench_tightness",
    title: "Bench setup tightness (arch, shoulder blades, leg drive) is lost",
    lifts: ["bench"],
    evidence: { bn_fast_ecc: 0.45, bn_asym: 0.3, bn_bar_path: 0.25, bn_stick_chest: 0.2 },
    why:
      "A fast drop to the chest and uneven lockout usually come from the base moving: shoulder blades slipping " +
      "out of retraction, the arch flattening or the feet relaxing, so the bar has no stable platform to press from.",
    cues: ["Shoulder blades 'down and in your back pockets' before unrack.", "Feet planted and pushing the floor away the whole rep."],
    weakPoints: ["Upper back", "Setup"],
  },
  {
    id: "set_too_hard",
    title: "The set was too hard for clean reps (fatigue)",
    lifts: ["squat", "bench", "deadlift"],
    evidence: { sq_speed_collapse: 0.55, bn_speed_collapse: 0.55, dl_speed_collapse: 0.55 },
    why:
      "Bar speed fell a lot from the best rep to the last. Technique faults that only show up on the last reps " +
      "are often fatigue, not skill: stopping sets a rep or two earlier (RPE 7-8) keeps practice quality high.",
    cues: ["End the set when a rep slows clearly compared with the first.", "Use back-off sets at RPE 7-8 for technique practice."],
    weakPoints: ["Work capacity"],
  },
];

/** Strengths are shown so feedback isn't only negative. */
export interface StrengthRule {
  id: string;
  lifts: MainLift[];
  views: CameraView[];
  title: string;
  /** Returns an evidence string if the strength is present. */
  check: (reps: RepMetrics[], velocityLoss: number | null) => string | null;
}

const vals = (reps: RepMetrics[], k: keyof RepMetrics): number[] =>
  reps.map((r) => r[k]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
const max = (xs: number[]) => (xs.length ? Math.max(...xs) : NaN);
const min = (xs: number[]) => (xs.length ? Math.min(...xs) : NaN);

export const STRENGTHS: StrengthRule[] = [
  {
    id: "consistent_speed", lifts: ["squat", "bench", "deadlift"], views: ANY,
    title: "Consistent bar speed across the set",
    check: (reps, vl) =>
      reps.length >= 3 && vl !== null && vl < 0.15
        ? `Speed only dropped ${pct(vl)} over ${reps.length} reps: the load was well chosen and positions held.`
        : null,
  },
  {
    id: "good_depth", lifts: ["squat"], views: SIDE, title: "Hit depth on every rep",
    check: (reps) => {
      const d = vals(reps, "depth");
      return d.length > 0 && d.length === reps.length && min(d) > 0.01 ? `Every rep went below parallel.` : null;
    },
  },
  {
    id: "stable_torso", lifts: ["squat", "deadlift"], views: SIDE, title: "Torso angle held out of the bottom",
    check: (reps) => {
      const g = vals(reps, "torsoAngleGainEarly");
      return g.length > 0 && max(g) < 4 ? `Torso angle changed by at most ${deg(max(g))} early in the lift.` : null;
    },
  },
  {
    id: "tight_bar_path", lifts: ["squat", "deadlift"], views: SIDE, title: "Bar stayed over mid-foot",
    check: (reps) => {
      const b = vals(reps, "barDriftMax");
      return b.length > 0 && max(b) < 0.03 ? `Bar never drifted more than ${pct(max(b))} of your height from mid-foot.` : null;
    },
  },
];
