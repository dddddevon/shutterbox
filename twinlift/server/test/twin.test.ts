import { describe, expect, it } from "vitest";
import type { Profile, Workout, MealEntry, SleepEntry } from "../../shared/types.js";
import { buildTwin, simulateScenario, predictOn, calibrationMessage } from "../src/twin/build.js";
import { addDays } from "../src/twin/dates.js";
import { e1rmOf, weightFor } from "../src/twin/rep-curve.js";
import { nelderMead } from "../src/twin/fit.js";
import type { TwinData } from "../src/twin/lifestyle.js";

const profile: Profile = {
  displayName: "Test", handle: "test", bio: null, sex: "male", birthYear: 1998, heightCm: 178,
  bodyweightKg: 90, trainingAgeYears: 4, conditions: null, units: "kg", defaultVisibility: "private",
  profilePublic: false, aiConsent: false, avatarId: null, bodyPhotoId: null, anthropometry: null,
};

let n = 0;
const wo = (date: string, exercise: "squat" | "bench" | "deadlift", sets: [number, number, number?][], max = false): Workout => ({
  id: `w${n++}`, date, notes: null, cardio: [], createdAt: date,
  exercises: [{ exercise, sets: sets.map(([weightKg, reps, rpe]) => ({ weightKg, reps, rpe: rpe ?? null, isMaxAttempt: max })) }],
});
const meal = (date: string, protein: number, calories: number, alcohol = 0): MealEntry => ({
  id: `m${n++}`, date, name: "day", calories, proteinG: protein, carbsG: 300, fatG: 80, alcoholDrinks: alcohol,
  supplements: [], photoId: null, source: "manual", createdAt: date,
});
const sleep = (date: string, hours: number): SleepEntry => ({ id: `s${n++}`, date, hours, quality: 3 });

/** 10 weeks of deadlifts twice a week, steadily progressing, with healthy habits. */
function history(today: string): TwinData {
  const workouts: Workout[] = [];
  const meals: MealEntry[] = [];
  const sleeps: SleepEntry[] = [];
  for (let d = 70; d >= 1; d--) {
    const date = addDays(today, -d);
    meals.push(meal(date, 170, 3200));
    sleeps.push(sleep(date, 8));
    if (d % 7 === 0) workouts.push(wo(date, "deadlift", [[170 + (70 - d) * 0.15, 6, 8], [170 + (70 - d) * 0.15, 6, 8], [170 + (70 - d) * 0.15, 6, 8.5]]));
    if (d % 7 === 3) workouts.push(wo(date, "deadlift", [[160 + (70 - d) * 0.15, 5, 7], [160 + (70 - d) * 0.15, 5, 7]]));
  }
  return { profile, workouts, meals, sleep: sleeps, wellness: [], bodyweight: [], injuries: [] };
}

describe("rep curve", () => {
  it("round-trips weight <-> e1RM", () => {
    const e = e1rmOf(180, 6, 2, 26);
    expect(weightFor(e, 6, 2, 26)).toBeCloseTo(180, 6);
    expect(e1rmOf(200, 1, 0, 26)).toBe(200);
  });
});

describe("nelder-mead", () => {
  it("finds the minimum of a bowl", () => {
    const x = nelderMead((v) => (v[0]! - 1) ** 2 + (v[1]! + 2) ** 2, [0, 0], { maxIter: 500 });
    expect(x[0]).toBeCloseTo(1, 2);
    expect(x[1]).toBeCloseTo(-2, 2);
  });
});

describe("digital twin", () => {
  const today = "2026-12-24";

  it("produces sane estimates and a forecast", () => {
    const twin = buildTwin(history(today), { today });
    const dl = twin.lifts.find((l) => l.lift === "deadlift")!;
    expect(dl.today!.e1rm).toBeGreaterThan(200);
    expect(dl.today!.e1rm).toBeLessThan(250);
    expect(dl.today!.low).toBeLessThan(dl.today!.e1rm);
    expect(dl.series.some((p) => p.forecast)).toBe(true);
    expect(dl.params.source).toBe("personal");
    expect(dl.capacityTable[0]!.rpe10).toBeCloseTo(dl.today!.e1rm, 0);
    expect(dl.plan).not.toBeNull();
  });

  it("alcohol and short sleep after a hard Monday lower Thursday's predicted max", () => {
    const data = history(today);
    const monday = addDays(today, 1);
    const thursday = addDays(today, 4);
    const hard = wo(monday, "deadlift", [[180, 6, 8.5], [180, 6, 9], [180, 6, 9]]);
    const clean = simulateScenario(data, { lift: "deadlift", targetDate: thursday, days: [
      { date: monday, exercises: hard.exercises },
    ] }, today);
    const party = simulateScenario(data, { lift: "deadlift", targetDate: thursday, days: [
      { date: monday, exercises: hard.exercises, alcoholDrinks: 6 },
      { date: addDays(monday, 1), sleepHours: 5, alcoholDrinks: 4, proteinG: 80 },
      { date: addDays(monday, 2), sleepHours: 5.5 },
    ] }, today);
    expect(party.scenarioE1rm).toBeLessThan(clean.scenarioE1rm);
    expect(clean.scenarioE1rm).toBeLessThan(clean.baselineE1rm); // the session itself leaves fatigue
  });

  it("a real max above the prediction raises the estimate and lowers the rep constant", () => {
    const data = history(today);
    const before = predictOn(data, today, "deadlift", today, true);
    const target = Math.round(before.e1rm + 12);
    data.workouts.push(wo(today, "deadlift", [[target, 1, 10]], true));
    const after = predictOn(data, today, "deadlift", today);
    const res = calibrationMessage("deadlift", target, 1, before, after, target);
    expect(after.e1rm).toBeGreaterThan(before.e1rm + 6);
    expect(after.params.repConstant).toBeLessThan(before.params.repConstant);
    expect(res.surprise).toBeGreaterThan(10);
    console.log(res.message);
  });

  it("explains factors: heavy drinking shows up as a negative alcohol contribution", () => {
    const data = history(today);
    data.meals.push(meal(addDays(today, -1), 0, 0, 8));
    const twin = buildTwin(data, { today });
    const dl = twin.lifts.find((l) => l.lift === "deadlift")!;
    const alcohol = dl.factors.find((f) => f.factor === "alcohol");
    expect(alcohol && alcohol.deltaKg < 0).toBe(true);
  });

  it("works with no data at all", () => {
    const twin = buildTwin({ profile, workouts: [], meals: [], sleep: [], wellness: [], bodyweight: [], injuries: [] }, { today });
    expect(twin.lifts).toHaveLength(3);
    expect(twin.lifts[0]!.plan).toBeNull();
  });
});
