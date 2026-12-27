/**
 * Accessory library: which exercise fixes which root cause, for which lift.
 * The engine picks the entries for the top root causes, then adds one for the sticking region.
 * Prescriptions are conservative defaults for intermediate lifters; the twin's capacity table
 * in the app gives actual weights.
 */
import type { MainLift } from "../types";

export interface AccessoryEntry {
  exercise: string;
  prescription: string;
  reason: string;
}

/** rootCauseId -> lift -> accessories (most useful first). */
export const ACCESSORIES_BY_CAUSE: Record<string, Partial<Record<MainLift, AccessoryEntry[]>>> = {
  bracing_loss: {
    squat: [
      { exercise: "Pause squat (2-3 s in the hole)", prescription: "3 x 3 @ 70-75% of 1RM", reason: "Forces you to hold the brace at the bottom, where yours leaks." },
      { exercise: "Belt bracing drill + McGill big 3 (curl-up, side plank, bird dog)", prescription: "Daily, 3 rounds of 10 s holds", reason: "Teaches 360° breathing and trunk stiffness without load." },
    ],
    deadlift: [
      { exercise: "Paused deadlift (pause 2 cm off the floor)", prescription: "3 x 2 @ 65-70%", reason: "Holding the position off the floor exposes and trains the brace at liftoff." },
      { exercise: "Belt bracing drill + McGill big 3", prescription: "Daily, 3 rounds of 10 s holds", reason: "Builds the breathing pattern and trunk endurance the pull needs." },
    ],
    bench: [
      { exercise: "Paused bench with full-body tension reset", prescription: "4 x 3 @ 70%", reason: "Practise keeping the arch, legs and breath locked through the pause." },
    ],
  },
  quad_weakness: {
    squat: [
      { exercise: "Front squat or high-bar pause squat", prescription: "4 x 5 @ RPE 7", reason: "More upright torso puts the work on the quads." },
      { exercise: "Leg press or hack squat", prescription: "3 x 10-12 @ RPE 8", reason: "Quad volume without loading the back." },
    ],
    deadlift: [
      { exercise: "Deficit deadlift (3-5 cm)", prescription: "3 x 4 @ 65-70%", reason: "Lengthens the knee-dominant start of the pull." },
      { exercise: "Front squat", prescription: "3 x 5 @ RPE 7", reason: "Builds the quads that break the bar off the floor." },
    ],
  },
  posterior_chain_weakness: {
    squat: [
      { exercise: "Pin squat from just above parallel", prescription: "3 x 3 @ RPE 8", reason: "Trains the top half from a dead stop." },
      { exercise: "Romanian deadlift", prescription: "3 x 8 @ RPE 7", reason: "Hip extensor strength for the finish." },
    ],
    deadlift: [
      { exercise: "Block pull / rack pull from just below the knee", prescription: "3 x 3 @ 90-100% of 1RM", reason: "Overloads the lockout range." },
      { exercise: "Hip thrust", prescription: "3 x 8 @ RPE 8", reason: "Glute strength for finishing the hips." },
      { exercise: "Romanian deadlift", prescription: "3 x 6-8 @ RPE 7", reason: "Hamstring and erector strength through the mid-range." },
    ],
  },
  upper_back_position: {
    squat: [
      { exercise: "Safety-bar squat or front squat", prescription: "3 x 5 @ RPE 7", reason: "Punishes upper-back rounding so you learn to resist it." },
      { exercise: "Chest-supported row", prescription: "4 x 10 @ RPE 8", reason: "Builds the upper back that holds the bar in place." },
    ],
  },
  lat_disengagement: {
    deadlift: [
      { exercise: "Straight-arm lat pulldown", prescription: "3 x 12-15", reason: "Teaches the lat squeeze that keeps the bar on your legs." },
      { exercise: "Snatch-grip RDL", prescription: "3 x 6 @ RPE 7", reason: "Upper back and lats have to work hard to keep the bar close." },
    ],
    bench: [
      { exercise: "Spoto press (pause 2-3 cm above chest)", prescription: "3 x 4 @ 70-75%", reason: "Forces a consistent, lat-controlled path to the chest." },
      { exercise: "Lat pulldown / pull-ups", prescription: "3 x 8-10", reason: "Stronger lats give a more stable bar path." },
    ],
  },
  setup_wedge: {
    deadlift: [
      { exercise: "Slack-pull practice (no-lift wedge drill)", prescription: "Every warm-up set: 3 s pull of the slack before the bar leaves", reason: "Grooves the start position until it's automatic." },
      { exercise: "Paused deadlift at the knee", prescription: "3 x 2 @ 65%", reason: "Builds awareness of positions through the pull." },
    ],
  },
  hip_control: {
    squat: [
      { exercise: "Tempo squat (3 s down) with a band above the knees", prescription: "3 x 5 @ 60-65%", reason: "Teaches knees-out tracking under control." },
      { exercise: "Copenhagen plank + side-lying hip abduction", prescription: "3 x 20-30 s / 3 x 15", reason: "Adductor and glute-med strength for knee and pelvis control." },
    ],
    deadlift: [
      { exercise: "Single-leg RDL", prescription: "3 x 8 each side", reason: "Exposes and fixes side-to-side hip control." },
    ],
  },
  mobility_depth: {
    squat: [
      { exercise: "Goblet squat holds + ankle rocks", prescription: "Daily, 3 x 30 s", reason: "Opens the ankle and hip range the squat needs." },
      { exercise: "Box squat to just below parallel", prescription: "3 x 5 @ 60%", reason: "Teaches consistent depth with a target." },
    ],
  },
  pec_off_chest: {
    bench: [
      { exercise: "Long-pause bench (3 s)", prescription: "4 x 3 @ 70-75%", reason: "Builds strength right off the chest with no bounce." },
      { exercise: "Larsen press (feet up)", prescription: "3 x 6 @ RPE 7", reason: "Isolates upper-body strength off the chest." },
      { exercise: "Weighted dips or DB bench", prescription: "3 x 8-10", reason: "Pec and front-delt volume." },
    ],
  },
  triceps_lockout: {
    bench: [
      { exercise: "Close-grip bench", prescription: "4 x 5 @ RPE 8", reason: "Triceps-biased pressing through the full range." },
      { exercise: "Board press / pin press (top half)", prescription: "3 x 3 @ 95-105% of 1RM", reason: "Overloads the lockout." },
      { exercise: "Overhead triceps extension", prescription: "3 x 12", reason: "Long-head triceps volume." },
    ],
  },
  bench_tightness: {
    bench: [
      { exercise: "Setup practice: 3-count unrack hold", prescription: "Every working set", reason: "Locks the shoulder blades and arch before the first rep." },
      { exercise: "Tempo bench (3 s down)", prescription: "3 x 5 @ 65-70%", reason: "Controlled lowering keeps the platform stable." },
    ],
  },
  set_too_hard: {
    squat: [{ exercise: "Back-off sets", prescription: "3 x 4 @ RPE 7 after the top set", reason: "Technique practice with crisp reps." }],
    bench: [{ exercise: "Back-off sets", prescription: "3 x 5 @ RPE 7 after the top set", reason: "Technique practice with crisp reps." }],
    deadlift: [{ exercise: "Back-off sets", prescription: "2 x 3 @ RPE 7 after the top set", reason: "Technique practice with crisp reps." }],
  },
};

/** Sticking region -> accessory, used when the sticking point is clear. */
export const ACCESSORIES_BY_STICKING: Record<MainLift, { low: AccessoryEntry; mid: AccessoryEntry; high: AccessoryEntry }> = {
  squat: {
    low: { exercise: "Pause squat (3 s)", prescription: "3 x 3 @ 70%", reason: "You're slowest out of the hole." },
    mid: { exercise: "Pin squat at your sticking height", prescription: "3 x 2 @ RPE 8", reason: "Builds strength exactly where you slow down." },
    high: { exercise: "Banded or chain squat", prescription: "5 x 2 @ 60% + bands", reason: "Accommodating resistance overloads the top." },
  },
  bench: {
    low: { exercise: "Spoto press", prescription: "3 x 4 @ 70%", reason: "You're slowest just off the chest." },
    mid: { exercise: "Pin press at mid-range", prescription: "3 x 3 @ RPE 8", reason: "Dead-stop strength at your sticking point." },
    high: { exercise: "2-board press", prescription: "3 x 3 @ 95%", reason: "Overloads the lockout range." },
  },
  deadlift: {
    low: { exercise: "Deficit deadlift", prescription: "3 x 3 @ 70%", reason: "You're slowest off the floor." },
    mid: { exercise: "Paused deadlift at the knee", prescription: "3 x 2 @ 65%", reason: "Strength and position at the knee." },
    high: { exercise: "Block pull above the knee", prescription: "3 x 3 @ 95%", reason: "Overloads the lockout." },
  },
};
