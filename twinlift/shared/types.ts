/**
 * TwinLift shared API contract.
 *
 * Both server/ and web/ import this file, so a change here is a change to the API.
 * Rules that hold everywhere:
 *  - Weights are always kilograms on the wire. The web app converts to pounds for display.
 *  - Dates are ISO calendar dates "YYYY-MM-DD" in the user's local calendar
 *    (the day the thing happened). Timestamps are ISO 8601 UTC strings.
 *  - IDs are opaque random strings. Never derive meaning from them.
 */

export type ISODate = string; // "2026-12-27"
export type ISOTime = string; // "2026-12-27T14:03:00.000Z"

/* ------------------------------------------------------------------ */
/* Lifts and exercises                                                  */
/* ------------------------------------------------------------------ */

/** The three lifts the digital twin models in depth. */
export const MAIN_LIFTS = ["squat", "bench", "deadlift"] as const;
export type MainLift = (typeof MAIN_LIFTS)[number];

/**
 * Every exercise the logger knows. Anything else can be logged as "other" with a name.
 * Non-main exercises still add fatigue to the main lifts they overlap with
 * (see server/src/twin/transfer.ts).
 */
export const EXERCISES = [
  "squat", "bench", "deadlift",
  "ohp", "row", "pullup", "rdl", "front_squat", "pause_squat", "close_grip_bench",
  "incline_bench", "dip", "lunge", "leg_press", "hip_thrust", "good_morning",
  "back_extension", "plank", "ab_wheel", "lat_pulldown", "tricep_ext", "curl",
  "other",
] as const;
export type Exercise = (typeof EXERCISES)[number];

export const CARDIO_KINDS = ["run", "walk", "bike", "row_erg", "swim", "sport", "other"] as const;
export type CardioKind = (typeof CARDIO_KINDS)[number];

export interface SetEntry {
  weightKg: number;
  reps: number;
  /** Rate of perceived exertion 5-10 (10 = no reps left). Optional but improves the twin a lot. */
  rpe?: number | null;
  /** True for a deliberate max attempt / test. The twin trusts these the most. */
  isMaxAttempt?: boolean;
  /** True if the set was missed (did not complete the reps). */
  failed?: boolean;
}

export interface ExerciseEntry {
  exercise: Exercise;
  /** Only used when exercise === "other". */
  customName?: string | null;
  sets: SetEntry[];
}

export interface CardioEntry {
  kind: CardioKind;
  minutes: number;
  /** Average heart rate if known; used to size the fatigue cost. */
  avgHr?: number | null;
  distanceKm?: number | null;
}

export interface Workout {
  id: string;
  date: ISODate;
  notes?: string | null;
  exercises: ExerciseEntry[];
  cardio: CardioEntry[];
  createdAt: ISOTime;
}
export type WorkoutInput = Omit<Workout, "id" | "createdAt">;

/* ------------------------------------------------------------------ */
/* Lifestyle logs                                                       */
/* ------------------------------------------------------------------ */

export const SUPPLEMENTS = [
  "creatine", "caffeine", "protein_powder", "fish_oil", "vitamin_d",
  "magnesium", "beta_alanine", "multivitamin", "other",
] as const;
export type Supplement = (typeof SUPPLEMENTS)[number];

export interface MealEntry {
  id: string;
  date: ISODate;
  name: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  /** Standard drinks (14 g ethanol each). */
  alcoholDrinks: number;
  supplements: Supplement[];
  /** Media id of the meal photo, if one was attached. */
  photoId?: string | null;
  /** "manual" if typed in, "ai" if estimated from a photo (and maybe edited). */
  source: "manual" | "ai";
  createdAt: ISOTime;
}
export type MealInput = Omit<MealEntry, "id" | "createdAt">;

export interface SleepEntry {
  id: string;
  /** The date you woke up. */
  date: ISODate;
  hours: number;
  /** 1 (terrible) .. 5 (great). */
  quality: number;
}
export type SleepInput = Omit<SleepEntry, "id">;

export interface WellnessEntry {
  id: string;
  date: ISODate;
  /** 1 (calm) .. 5 (very stressed). */
  stress: number;
  /** 1 (fresh) .. 5 (very sore). */
  soreness: number;
  steps?: number | null;
}
export type WellnessInput = Omit<WellnessEntry, "id">;

export interface BodyweightEntry {
  id: string;
  date: ISODate;
  kg: number;
}
export type BodyweightInput = Omit<BodyweightEntry, "id">;

export const BODY_AREAS = [
  "lower_back", "upper_back", "neck", "shoulder", "elbow", "wrist",
  "hip", "groin", "knee", "ankle", "hamstring", "quad", "pec", "other",
] as const;
export type BodyArea = (typeof BODY_AREAS)[number];

export interface Injury {
  id: string;
  area: BodyArea;
  side: "left" | "right" | "both" | "na";
  /** 1 (niggle) .. 5 (cannot train it). */
  severity: number;
  startDate: ISODate;
  /** Null while the injury is active. */
  endDate?: ISODate | null;
  notes?: string | null;
}
export type InjuryInput = Omit<Injury, "id">;

/* ------------------------------------------------------------------ */
/* Profile                                                              */
/* ------------------------------------------------------------------ */

export type Sex = "male" | "female" | "intersex" | "prefer_not";
export type Units = "kg" | "lb";
export type Visibility = "private" | "followers" | "public";

export interface Anthropometry {
  /** Ratios measured from a front/side body photo (pose landmarks). */
  torsoToFemur: number | null;
  armToTorso: number | null;
  femurToTibia: number | null;
  /** Plain-language notes, e.g. "long femurs: expect more forward lean in the squat". */
  notes: string[];
  measuredAt: ISOTime;
}

export interface Profile {
  displayName: string;
  /** Public @handle, 3-20 chars, [a-z0-9_]. */
  handle: string;
  bio?: string | null;
  sex: Sex | null;
  birthYear: number | null;
  heightCm: number | null;
  /** Latest bodyweight (also kept as a time series). */
  bodyweightKg: number | null;
  trainingAgeYears: number | null;
  /** Free text: diseases, conditions, medications. Encrypted at rest. Never shared. */
  conditions: string | null;
  units: Units;
  /** Default visibility for new posts. */
  defaultVisibility: Visibility;
  /** Profile page visible to non-followers? */
  profilePublic: boolean;
  /** User agreed to send meal photos / form metrics to the AI service. */
  aiConsent: boolean;
  avatarId: string | null;
  bodyPhotoId: string | null;
  anthropometry: Anthropometry | null;
}
export type ProfileUpdate = Partial<Omit<Profile, "anthropometry">> & {
  anthropometry?: Omit<Anthropometry, "measuredAt"> | null;
};

/* ------------------------------------------------------------------ */
/* Auth                                                                 */
/* ------------------------------------------------------------------ */

export type ProviderId = "google" | "microsoft" | "apple";

export interface Me {
  id: string;
  email: string | null;
  profile: Profile;
  mfa: { totp: boolean; recoveryCodesLeft: number };
  /** Linked sign-in methods. */
  identities: { provider: ProviderId | "password"; email: string | null }[];
  /** True if this account must finish MFA setup before using the app (password accounts). */
  mustEnrollMfa: boolean;
  createdAt: ISOTime;
}

/** What GET /api/auth/session returns. */
export type SessionState =
  | { state: "anonymous" }
  | { state: "mfa_required" } // signed in with the first factor, TOTP still needed
  | { state: "authenticated"; me: Me };

export interface SessionInfo {
  id: string; // public id of the session (not the secret)
  current: boolean;
  createdAt: ISOTime;
  lastSeenAt: ISOTime;
  userAgent: string | null;
  ipPrefix: string | null; // e.g. "203.0.113.x"
}

/* ------------------------------------------------------------------ */
/* Digital twin                                                         */
/* ------------------------------------------------------------------ */

/** One day of the twin's simulation for one lift. */
export interface TwinPoint {
  date: ISODate;
  /** Predicted 1RM if you tested on this day (kg). */
  e1rm: number;
  /** 95% interval for e1rm. */
  low: number;
  high: number;
  /** Long-term capacity ignoring short-term fatigue (kg). */
  capacity: number;
  /** Short-term fatigue as a fraction of capacity, 0..1. */
  fatigue: number;
  /** 0..100: how recovered you are relative to your capacity. */
  readiness: number;
  /** True for days after today (forecast). */
  forecast: boolean;
}

/** A 1RM actually observed from a logged set (for plotting dots). */
export interface Observation {
  date: ISODate;
  /** e1RM implied by the set, after the twin's personal rep curve. */
  e1rm: number;
  weightKg: number;
  reps: number;
  rpe: number | null;
  isMaxAttempt: boolean;
  /** What the twin predicted for that day before seeing this set. */
  predictedBefore: number | null;
}

/** How one lifestyle factor moved today's predicted 1RM, versus a neutral baseline. */
export interface FactorContribution {
  factor:
    | "sleep" | "protein" | "calories" | "alcohol" | "stress" | "soreness"
    | "injury" | "creatine" | "training_fatigue" | "age";
  /** kg added (+) or removed (-) from today's predicted 1RM. */
  deltaKg: number;
  /** One sentence the UI can show as is. */
  explanation: string;
}

export interface CapacityRow {
  reps: number;
  /** Weight for that many reps at RPE 10, 9, 8, 7 (kg). */
  rpe10: number;
  rpe9: number;
  rpe8: number;
  rpe7: number;
}

export interface SessionPlan {
  topSet: { weightKg: number; reps: number; rpe: number };
  backoff: { weightKg: number; reps: number; sets: number; rpe: number };
  /** How many hard sets the twin thinks you can do today before quality drops. */
  hardSetBudget: number;
  note: string;
}

export interface TwinParams {
  /** Personal rep-curve constant: 1RM = w * (1 + (repsToFailure - 1) / repConstant). */
  repConstant: number;
  /** Fatigue half-life in days at neutral lifestyle. */
  fatigueHalfLifeDays: number;
  /** Fatigue added per unit of training stress. */
  fatigueGain: number;
  /** How strongly your recovery reacts to sleep, alcohol and protein (1 = population average). */
  sleepSensitivity: number;
  alcoholSensitivity: number;
  nutritionSensitivity: number;
  /** Number of observations the fit used. */
  fittedOn: number;
  /** "prior" until there is enough data to personalise. */
  source: "prior" | "personal";
}

export interface LiftTwin {
  lift: MainLift;
  today: TwinPoint | null;
  /** History + forecast, oldest first. */
  series: TwinPoint[];
  observations: Observation[];
  factors: FactorContribution[];
  capacityTable: CapacityRow[];
  plan: SessionPlan | null;
  params: TwinParams;
  /** Change in capacity over the last 28 days (kg). */
  trend28d: number | null;
  /** Best date in the next 14 days to test a max, if you rest. */
  peakDate: ISODate | null;
}

export interface TwinAlert {
  level: "info" | "warn" | "danger";
  message: string;
}

export interface TwinResponse {
  generatedAt: ISOTime;
  today: ISODate;
  lifts: LiftTwin[];
  /** Data quality 0..1: how much of the last 14 days has sleep and food logged. */
  dataCompleteness: number;
  alerts: TwinAlert[];
  /** Fixed reminder that this is an estimate, not medical advice. */
  disclaimer: string;
}

/** Body of POST /api/twin/calibrate: "I actually lifted this". */
export interface CalibrationInput {
  lift: MainLift;
  date: ISODate;
  weightKg: number;
  reps: number; // usually 1
  rpe?: number | null;
}
export interface CalibrationResult {
  before: { e1rm: number; params: TwinParams };
  after: { e1rm: number; params: TwinParams };
  /** Observed minus predicted (kg). */
  surprise: number;
  message: string;
}

/** One hypothetical day in a what-if simulation. Missing fields fall back to your recent averages. */
export interface ScenarioDay {
  date: ISODate;
  /** Hours slept the night BEFORE this date (you woke up on this date), like SleepEntry. */
  sleepHours?: number;
  alcoholDrinks?: number;
  proteinG?: number;
  calories?: number;
  stress?: number;
  /** Planned training for that day. */
  exercises?: ExerciseEntry[];
}
export interface SimulationInput {
  lift: MainLift;
  targetDate: ISODate;
  days: ScenarioDay[];
}
export interface SimulationResult {
  lift: MainLift;
  targetDate: ISODate;
  /** Predicted 1RM on the target date under the scenario. */
  scenarioE1rm: number;
  /** Predicted 1RM on the target date if you keep your recent habits. */
  baselineE1rm: number;
  series: TwinPoint[];
  explanation: string;
}

/* ------------------------------------------------------------------ */
/* Form check (pose analysis runs in the browser; results are stored)  */
/* ------------------------------------------------------------------ */

export type CameraView = "side" | "front" | "45deg" | "unknown";

/** Per-rep numbers measured from the video. Angles in degrees, distances normalised to body height. */
export interface RepMetrics {
  index: number;
  startSec: number;
  endSec: number;
  /** Concentric (lifting) duration. */
  concentricSec: number;
  eccentricSec: number | null;
  /** Peak / mean concentric velocity in body-heights per second (proxy for bar speed). */
  peakVelocity: number;
  meanVelocity: number;
  /** Where in the concentric the bar was slowest, 0 = bottom, 1 = lockout. */
  stickingPoint: number | null;
  /** Squat only: hip crease below knee top? Positive = below parallel. */
  depth: number | null;
  /** Torso angle from vertical at the bottom and its max increase during the first 30% of the concentric. */
  torsoAngleBottom: number | null;
  torsoAngleGainEarly: number | null;
  /** Hips rising faster than shoulders (ratio of hip to shoulder vertical speed in the first 30%). */
  hipShoulderRiseRatio: number | null;
  /** Horizontal bar (wrist) drift relative to mid-foot, body heights. */
  barDriftMax: number | null;
  /** Frontal view: knee travel inside the ankle line (positive = valgus), body heights. */
  kneeValgus: number | null;
  /** Bench: elbow flare angle at the bottom (upper arm vs torso). */
  elbowFlare: number | null;
  /** Left/right timing difference at lockout in seconds (only meaningful from the front). */
  lockoutAsymmetrySec: number | null;
  /** Torso length shrinkage at the start of the pull / bottom of squat (spine flexion proxy), fraction. */
  torsoShortening: number | null;
}

export interface FormMetrics {
  lift: MainLift;
  view: CameraView;
  fps: number;
  durationSec: number;
  /** 0..1, share of frames where the pose model was confident. */
  trackingQuality: number;
  reps: RepMetrics[];
  /** Velocity loss from fastest to last rep, 0..1. Used to estimate RPE. */
  velocityLoss: number | null;
  /** RPE estimated from velocity loss and last-rep speed. */
  estimatedRpe: number | null;
}

export interface FormFinding {
  /** Stable machine id, e.g. "bracing_loss". */
  id: string;
  /** "root_cause" is the deep reason; "symptom" is what was seen on video. */
  kind: "root_cause" | "symptom" | "strength";
  title: string;
  /** 0..1 confidence from the evidence model. */
  confidence: number;
  /** Plain explanation of why the engine thinks this. */
  why: string;
  /** Which measurements drove it, human readable ("hips rose 1.8x faster than shoulders in rep 3"). */
  evidence: string[];
  /** Coaching cues (internal and external). */
  cues: string[];
  /** Ids of symptoms this root cause explains. */
  explains?: string[];
}

export interface AccessoryRec {
  exercise: string;
  prescription: string; // "3 x 5 @ RPE 7, 2-3 s pause"
  reason: string;
  /** Finding id it addresses. */
  addresses: string;
}

export interface FormReport {
  findings: FormFinding[];
  accessories: AccessoryRec[];
  /** One-paragraph summary leading with the main root cause. */
  summary: string;
  /** Muscle groups the evidence says are limiting. */
  weakPoints: string[];
}

export interface FormAnalysis {
  id: string;
  date: ISODate;
  lift: MainLift;
  /** What the lifter says the set was (helps the twin). */
  set: SetEntry | null;
  metrics: FormMetrics;
  report: FormReport;
  /** Optional AI-written coaching paragraph. */
  aiNarrative?: string | null;
  createdAt: ISOTime;
}
export type FormAnalysisInput = Omit<FormAnalysis, "id" | "createdAt" | "aiNarrative">;

/* ------------------------------------------------------------------ */
/* Social                                                               */
/* ------------------------------------------------------------------ */

export type PostKind = "progress" | "pr" | "video" | "text";

export interface ChartSnapshot {
  lift: MainLift;
  points: { date: ISODate; e1rm: number }[];
}

export interface PublicUser {
  id: string;
  handle: string;
  displayName: string;
  avatarId: string | null;
}

export interface Post {
  id: string;
  author: PublicUser;
  kind: PostKind;
  caption: string;
  mediaId: string | null;
  mediaType: "image" | "video" | null;
  chart: ChartSnapshot | null;
  pr: { lift: MainLift; weightKg: number; reps: number } | null;
  visibility: Visibility;
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
  createdAt: ISOTime;
}
export interface PostInput {
  kind: PostKind;
  caption: string;
  mediaId?: string | null;
  chart?: ChartSnapshot | null;
  pr?: { lift: MainLift; weightKg: number; reps: number } | null;
  visibility: Visibility;
}

export interface Comment {
  id: string;
  author: PublicUser;
  body: string;
  createdAt: ISOTime;
}

export interface UserCard extends PublicUser {
  bio: string | null;
  followers: number;
  following: number;
  /** none | pending (request sent) | accepted. */
  myFollow: "none" | "pending" | "accepted";
  isMe: boolean;
  /** False if the profile is private and you do not follow them. */
  canSeePosts: boolean;
}

export interface FollowRequest {
  from: PublicUser;
  createdAt: ISOTime;
}

/* ------------------------------------------------------------------ */
/* Media and AI                                                         */
/* ------------------------------------------------------------------ */

export interface MediaUploadResult {
  id: string;
  type: "image" | "video";
  bytes: number;
}

export interface FoodEstimate {
  name: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  alcoholDrinks: number;
  /** 0..1 */
  confidence: number;
  notes: string;
}

/** Shape of every error response. */
export interface ApiError {
  error: string;
  /** Field-level problems for 400s. */
  issues?: { path: string; message: string }[];
}

/** Paged list wrapper. */
export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}
