/**
 * Turns your logs into one "day" record per calendar date, then into the three numbers the
 * twin's equations use each day:
 *
 *   recovery   (R) – how fast fatigue clears tonight. 1 = neutral, 0.6 = 40% slower.
 *   adaptation (E) – how much of today's training turns into lasting strength. 1 = neutral.
 *   acute      (A) – a same-day performance multiplier (injury, bad night, hangover, caffeine).
 *
 * Every coefficient here is an evidence-informed starting point (see docs/twinlift-guide for
 * sources). The per-person "sensitivity" parameters are learned by fit.ts.
 */
import type {
  BodyArea, BodyweightEntry, ExerciseEntry, CardioEntry, Injury, MainLift, MealEntry, Profile,
  SleepEntry, WellnessEntry, Workout,
} from "../../../shared/types.js";
import { ageOn, dayNum, isoOf } from "./dates.js";

export interface TwinData {
  profile: Profile;
  workouts: Workout[];
  meals: MealEntry[];
  sleep: SleepEntry[];
  wellness: WellnessEntry[];
  bodyweight: BodyweightEntry[];
  injuries: Injury[];
}

/** Everything known about one calendar day. Undefined = not logged. */
export interface Day {
  day: number;
  exercises: ExerciseEntry[];
  cardio: CardioEntry[];
  sleepHours?: number; // night that ENDED this morning
  sleepQuality?: number;
  calories?: number;
  proteinG?: number;
  alcoholDrinks: number;
  caffeine: boolean;
  creatine: boolean;
  stress?: number;
  soreness?: number;
  bodyweightKg: number;
  age: number;
  /** Injury severity weighted per lift (0 = none). */
  injuryLoad: Record<MainLift, number>;
}

/** Personal sensitivities (1 = population average). Learned by fit.ts. */
export interface Sensitivities {
  sleep: number;
  alcohol: number;
  nutrition: number;
}

/** Which factors to switch to "neutral" — used to explain what each factor cost you. */
export type Neutralize = Partial<Record<
  "sleep" | "protein" | "calories" | "alcohol" | "stress" | "soreness" | "injury" | "creatine" | "age",
  boolean
>>;

/** How much an injury in each body area limits each lift (0..1). */
const INJURY_MAP: Record<BodyArea, Record<MainLift, number>> = {
  lower_back: { squat: 0.8, bench: 0.2, deadlift: 1.0 },
  upper_back: { squat: 0.4, bench: 0.4, deadlift: 0.5 },
  neck:       { squat: 0.3, bench: 0.3, deadlift: 0.3 },
  shoulder:   { squat: 0.3, bench: 1.0, deadlift: 0.15 },
  elbow:      { squat: 0.2, bench: 0.8, deadlift: 0.2 },
  wrist:      { squat: 0.2, bench: 0.6, deadlift: 0.3 },
  hip:        { squat: 0.8, bench: 0.1, deadlift: 0.7 },
  groin:      { squat: 0.7, bench: 0.05, deadlift: 0.5 },
  knee:       { squat: 1.0, bench: 0.05, deadlift: 0.4 },
  ankle:      { squat: 0.6, bench: 0.05, deadlift: 0.3 },
  hamstring:  { squat: 0.4, bench: 0.0, deadlift: 0.8 },
  quad:       { squat: 0.8, bench: 0.0, deadlift: 0.3 },
  pec:        { squat: 0.0, bench: 1.0, deadlift: 0.1 },
  other:      { squat: 0.3, bench: 0.3, deadlift: 0.3 },
};

export function defaultBodyweight(profile: Profile): number {
  if (profile.bodyweightKg) return profile.bodyweightKg;
  return profile.sex === "female" ? 65 : 80;
}

/** Build one Day per date from firstDay to lastDay inclusive. */
export function buildDays(data: TwinData, firstDay: number, lastDay: number): Day[] {
  const n = lastDay - firstDay + 1;
  const bwDefault = defaultBodyweight(data.profile);
  const days: Day[] = [];
  for (let i = 0; i < n; i++) {
    const d = firstDay + i;
    days.push({
      day: d,
      exercises: [],
      cardio: [],
      alcoholDrinks: 0,
      caffeine: false,
      creatine: false,
      bodyweightKg: bwDefault,
      age: ageOn(data.profile.birthYear, isoOf(d)),
      injuryLoad: { squat: 0, bench: 0, deadlift: 0 },
    });
  }
  const at = (iso: string): Day | undefined => days[dayNum(iso) - firstDay];

  for (const w of data.workouts) {
    const day = at(w.date);
    if (!day) continue;
    day.exercises.push(...w.exercises);
    day.cardio.push(...w.cardio);
  }
  for (const m of data.meals) {
    const day = at(m.date);
    if (!day) continue;
    day.calories = (day.calories ?? 0) + m.calories;
    day.proteinG = (day.proteinG ?? 0) + m.proteinG;
    day.alcoholDrinks += m.alcoholDrinks;
    if (m.supplements.includes("caffeine")) day.caffeine = true;
    if (m.supplements.includes("creatine")) day.creatine = true;
  }
  for (const s of data.sleep) {
    const day = at(s.date);
    if (!day) continue;
    day.sleepHours = s.hours;
    day.sleepQuality = s.quality;
  }
  for (const w of data.wellness) {
    const day = at(w.date);
    if (!day) continue;
    day.stress = w.stress;
    day.soreness = w.soreness;
  }
  // Bodyweight: carry the latest known value forward.
  const bw = [...data.bodyweight].sort((a, b) => a.date.localeCompare(b.date));
  let bi = 0;
  let current = bw.length > 0 && dayNum(bw[0]!.date) <= firstDay ? bw[0]!.kg : bwDefault;
  for (const day of days) {
    while (bi < bw.length && dayNum(bw[bi]!.date) <= day.day) current = bw[bi++]!.kg;
    day.bodyweightKg = current;
  }
  // Injuries: active from start to end date (or forever while open).
  for (const inj of data.injuries) {
    const s = dayNum(inj.startDate);
    const e = inj.endDate ? dayNum(inj.endDate) : Infinity;
    for (const day of days) {
      if (day.day < s || day.day > e) continue;
      for (const lift of ["squat", "bench", "deadlift"] as const) {
        day.injuryLoad[lift] = Math.max(day.injuryLoad[lift], inj.severity * INJURY_MAP[inj.area][lift]);
      }
    }
  }
  return days;
}

/** Estimated daily energy need (Mifflin-St Jeor x 1.55 activity). */
export function tdee(profile: Profile, bodyweightKg: number, age: number): number {
  const h = profile.heightCm ?? (profile.sex === "female" ? 163 : 176);
  const sexTerm = profile.sex === "male" ? 5 : profile.sex === "female" ? -161 : -78;
  return (10 * bodyweightKg + 6.25 * h - 5 * age + sexTerm) * 1.55;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

export interface DayTerms {
  sleep: number;
  protein: number;
  calories: number;
  alcohol: number;
  stress: number;
}

/**
 * The lifestyle terms for the night after `day` (sleep comes from `next`, the morning after).
 * Each term is a fractional change in recovery speed: -0.1 = 10% slower fatigue clearance.
 */
export function dayTerms(
  profile: Profile, day: Day, next: Day | undefined, sens: Sensitivities, neutral: Neutralize,
): DayTerms {
  const terms: DayTerms = { sleep: 0, protein: 0, calories: 0, alcohol: 0, stress: 0 };

  const hours = next?.sleepHours;
  if (hours != null && !neutral.sleep) {
    const need = day.age <= 25 ? 8 : 7.5;
    // ~7% slower recovery per hour of sleep missed; a little benefit from extra sleep.
    terms.sleep = sens.sleep * (clamp(0.07 * (hours - need), -0.4, 0.06) + 0.025 * ((next?.sleepQuality ?? 3) - 3));
  }
  if (day.proteinG != null && !neutral.protein) {
    const gPerKg = day.proteinG / day.bodyweightKg;
    // Recovery and muscle repair plateau around 1.6 g/kg/day (Morton et al. 2018).
    terms.protein = sens.nutrition * clamp((gPerKg - 1.6) * 0.15, -0.2, 0.03);
  }
  if (day.calories != null && !neutral.calories) {
    const need = tdee(profile, day.bodyweightKg, day.age);
    const balance = (day.calories - need) / need;
    terms.calories = sens.nutrition * clamp(balance * 0.4, -0.15, 0.04);
  }
  if (day.alcoholDrinks > 0 && !neutral.alcohol) {
    // Heavy drinking after training cuts muscle protein synthesis ~24-37% (Parr et al. 2014).
    terms.alcohol = -sens.alcohol * Math.min(0.4, 0.04 * day.alcoholDrinks + 0.008 * Math.max(0, day.alcoholDrinks - 4) ** 2);
  }
  if (day.stress != null && !neutral.stress) {
    terms.stress = day.stress > 3 ? -0.05 * (day.stress - 3) : 0.01 * (3 - day.stress);
  }
  return terms;
}

/** Fatigue-clearance multiplier for the night after `day`. */
export function recoveryOf(t: DayTerms): number {
  return clamp(1 + t.sleep + t.protein + t.calories + t.alcohol + t.stress, 0.4, 1.25);
}

/** Share of today's training that becomes lasting strength. */
export function adaptationOf(t: DayTerms): number {
  return clamp(1 + 1.0 * t.protein + 0.8 * t.calories + 0.6 * t.sleep + 0.8 * t.alcohol + 0.3 * t.stress, 0.3, 1.2);
}

/** Older lifters clear fatigue more slowly: +1% half-life per year over 30. */
export function ageHalfLifeScale(age: number, neutral: Neutralize): number {
  if (neutral.age) return 1;
  return 1 + 0.01 * Math.max(0, age - 30);
}

/**
 * Same-day performance multiplier for one lift.
 * `days` and `i` let us look back (yesterday's drinks, creatine consistency).
 */
export function acuteOf(days: Day[], i: number, lift: MainLift, neutral: Neutralize): { total: number; parts: Record<string, number> } {
  const day = days[i]!;
  const parts: Record<string, number> = {};
  if (!neutral.injury && day.injuryLoad[lift] > 0) parts.injury = -0.035 * day.injuryLoad[lift];
  if (!neutral.sleep && day.sleepHours != null && day.sleepHours < 6) parts.sleep = -0.012 * (6 - day.sleepHours);
  const yesterday = days[i - 1];
  if (!neutral.alcohol && yesterday && yesterday.alcoholDrinks > 3) parts.alcohol = -Math.min(0.06, 0.008 * (yesterday.alcoholDrinks - 3));
  if (day.caffeine) parts.caffeine = 0.015;
  if (!neutral.soreness && day.soreness != null && day.soreness > 3) parts.soreness = -0.01 * (day.soreness - 3);
  if (!neutral.creatine) {
    // Creatine adds ~2% once muscle stores are saturated (~3 weeks of daily use).
    let taken = 0;
    for (let k = Math.max(0, i - 20); k <= i; k++) if (days[k]!.creatine) taken++;
    const share = taken / 21;
    if (share > 0.3) parts.creatine = 0.02 * Math.min(1, (share - 0.3) / 0.5);
  }
  let total = 1;
  for (const v of Object.values(parts)) total += v;
  return { total: clamp(total, 0.5, 1.1), parts };
}
