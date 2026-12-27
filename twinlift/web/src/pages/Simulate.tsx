/**
 * What-if simulator: "If I deadlift Monday, sleep 6 h and have 4 drinks Tuesday,
 * what can I pull on Thursday?" Each day you leave blank uses your recent averages.
 */
import { useState } from "react";
import type { ExerciseEntry, MainLift, ScenarioDay, SimulationResult } from "../../../shared/types";
import { MAIN_LIFTS } from "../../../shared/types";
import { errorMessage, post } from "../lib/api";
import { useMe } from "../lib/auth";
import { addDays, fmtDate, LIFT_LABEL, todayISO } from "../lib/format";
import { fmtW, fromDisplay } from "../lib/units";
import { Card, ErrorBox, Notice, NumberInput, Select, TextInput } from "../components/ui";
import { E1rmChart } from "../components/charts/E1rmChart";

interface DayForm {
  date: string;
  sleepHours: number | null;
  alcoholDrinks: number | null;
  proteinG: number | null;
  calories: number | null;
  stress: number | null;
  train: boolean;
  weight: number | null; // display units
  sets: number | null;
  reps: number | null;
  rpe: number | null;
}

const blankDay = (date: string): DayForm => ({ date, sleepHours: null, alcoholDrinks: null, proteinG: null, calories: null, stress: null, train: false, weight: null, sets: 3, reps: 5, rpe: 8 });

export function Simulate() {
  const u = useMe().profile.units;
  const [lift, setLift] = useState<MainLift>("deadlift");
  const [target, setTarget] = useState(addDays(todayISO(), 3));
  const [days, setDays] = useState<DayForm[]>(() => daysBetween(todayISO(), addDays(todayISO(), 3)).map(blankDay));
  const [res, setRes] = useState<SimulationResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const changeTarget = (t: string) => {
    setTarget(t);
    const want = daysBetween(todayISO(), t);
    setDays((old) => want.map((d) => old.find((o) => o.date === d) ?? blankDay(d)));
  };
  const upd = (i: number, p: Partial<DayForm>) => setDays((ds) => ds.map((d, j) => (j === i ? { ...d, ...p } : d)));

  const run = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    const scenario: ScenarioDay[] = days.map((d) => {
      const day: ScenarioDay = { date: d.date };
      if (d.sleepHours != null) day.sleepHours = d.sleepHours;
      if (d.alcoholDrinks != null) day.alcoholDrinks = d.alcoholDrinks;
      if (d.proteinG != null) day.proteinG = d.proteinG;
      if (d.calories != null) day.calories = d.calories;
      if (d.stress != null) day.stress = d.stress;
      if (d.train && d.weight && d.sets && d.reps) {
        const ex: ExerciseEntry = { exercise: lift, sets: Array.from({ length: d.sets }, () => ({ weightKg: fromDisplay(d.weight!, u), reps: d.reps!, rpe: d.rpe })) };
        day.exercises = [ex];
      }
      return day;
    });
    try {
      setRes(await post<SimulationResult>("/twin/simulate", { lift, targetDate: target, days: scenario }));
    } catch (ex) { setErr(errorMessage(ex)); } finally { setBusy(false); }
  };

  return (
    <div>
      <h1>What-if simulator</h1>
      <p className="muted">Plan the next few days and see what your twin predicts for test day. Leave a field empty to use your usual (last 14 days) habits.</p>
      <form onSubmit={run}>
        <Card>
          <div className="grid2">
            <Select label="Lift" value={lift} onChange={(e) => setLift(e.target.value as MainLift)}>
              {MAIN_LIFTS.map((l) => <option key={l} value={l}>{LIFT_LABEL[l]}</option>)}
            </Select>
            <TextInput label="Test day" type="date" min={addDays(todayISO(), 1)} max={addDays(todayISO(), 28)} value={target} onChange={(e) => changeTarget(e.target.value)} />
          </div>
        </Card>
        {days.map((d, i) => (
          <Card key={d.date} title={fmtDate(d.date, { weekday: "long", month: "short", day: "numeric" })}>
            <div className="grid2">
              <NumberInput label="Sleep (h)" min={0} max={16} step="0.5" value={d.sleepHours} onChange={(v) => upd(i, { sleepHours: v })} placeholder="usual" />
              <NumberInput label="Alcohol (drinks)" min={0} max={30} step="1" value={d.alcoholDrinks} onChange={(v) => upd(i, { alcoholDrinks: v })} placeholder="usual" />
              <NumberInput label="Protein (g)" min={0} max={600} value={d.proteinG} onChange={(v) => upd(i, { proteinG: v })} placeholder="usual" />
              <NumberInput label="Calories" min={0} max={10000} value={d.calories} onChange={(v) => upd(i, { calories: v })} placeholder="usual" />
              <Select label="Stress" value={d.stress ?? ""} onChange={(e) => upd(i, { stress: e.target.value ? Number(e.target.value) : null })}>
                <option value="">usual</option>
                {[1, 2, 3, 4, 5].map((s) => <option key={s} value={s}>{s}</option>)}
              </Select>
            </div>
            <label className="chk"><input type="checkbox" checked={d.train} onChange={(e) => upd(i, { train: e.target.checked })} /> Train {LIFT_LABEL[lift].toLowerCase()} this day</label>
            {d.train && (
              <div className="grid2">
                <NumberInput label={`Weight (${u})`} min={0} step="2.5" value={d.weight ?? ""} onChange={(v) => upd(i, { weight: v })} />
                <NumberInput label="Sets" min={1} max={15} value={d.sets} onChange={(v) => upd(i, { sets: v })} />
                <NumberInput label="Reps" min={1} max={30} value={d.reps} onChange={(v) => upd(i, { reps: v })} />
                <NumberInput label="RPE" min={5} max={10} step="0.5" value={d.rpe} onChange={(v) => upd(i, { rpe: v })} />
              </div>
            )}
          </Card>
        ))}
        <ErrorBox error={err} />
        <button className="btn primary" type="submit" disabled={busy}>{busy ? "Simulating…" : "Run simulation"}</button>
      </form>

      {res && (
        <Card title={`Predicted ${LIFT_LABEL[res.lift]} on ${fmtDate(res.targetDate, { weekday: "short", month: "short", day: "numeric" })}`}>
          <div className="grid2">
            <div className="stat"><div className="k">This plan</div><div className="v">{fmtW(res.scenarioE1rm, u)}</div></div>
            <div className="stat"><div className="k">Your usual habits</div><div className="v">{fmtW(res.baselineE1rm, u)}</div></div>
            <div className="stat"><div className="k">Difference</div><div className={`v ${res.scenarioE1rm >= res.baselineE1rm ? "delta-up" : "delta-down"}`}>{res.scenarioE1rm >= res.baselineE1rm ? "+" : "−"}{fmtW(Math.abs(res.scenarioE1rm - res.baselineE1rm), u)}</div></div>
          </div>
          <Notice level="info">{res.explanation}</Notice>
          <E1rmChart title="Scenario predicted one-rep max" series={res.series} seriesLabel="This plan" units={u} height={220} />
        </Card>
      )}
    </div>
  );
}

function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 29; d = addDays(d, 1)) out.push(d);
  return out;
}
