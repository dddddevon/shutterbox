/**
 * Calibrate: "the twin said 230, I actually pulled 240".
 * The server logs the set as a trusted max attempt, re-fits your personal parameters and
 * returns before/after so you can see how the twin learned.
 */
import { useState } from "react";
import type { CalibrationResult, MainLift, TwinParams } from "../../../shared/types";
import { MAIN_LIFTS } from "../../../shared/types";
import { errorMessage, post } from "../lib/api";
import { useMe } from "../lib/auth";
import { LIFT_LABEL, todayISO } from "../lib/format";
import { fmtW, fromDisplay } from "../lib/units";
import { Card, ErrorBox, Notice, NumberInput, Select, TextInput } from "../components/ui";

export function Calibrate() {
  const u = useMe().profile.units;
  const [lift, setLift] = useState<MainLift>("deadlift");
  const [date, setDate] = useState(todayISO());
  const [weight, setWeight] = useState<number | null>(null);
  const [reps, setReps] = useState<number | null>(1);
  const [rpe, setRpe] = useState<number | null>(10);
  const [res, setRes] = useState<CalibrationResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <div>
      <h1>Calibrate your twin</h1>
      <p className="muted">Did a lift that beat (or missed) the prediction? Enter what really happened. The twin treats it as strong evidence, updates your strength estimate, and re-learns how your reps translate into a max.</p>
      <Card>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!weight || !reps) return;
            setErr(null);
            setBusy(true);
            try {
              setRes(await post<CalibrationResult>("/twin/calibrate", { lift, date, weightKg: fromDisplay(weight, u), reps, rpe }));
            } catch (ex) { setErr(errorMessage(ex)); } finally { setBusy(false); }
          }}
        >
          <div className="grid2">
            <Select label="Lift" value={lift} onChange={(e) => setLift(e.target.value as MainLift)}>
              {MAIN_LIFTS.map((l) => <option key={l} value={l}>{LIFT_LABEL[l]}</option>)}
            </Select>
            <TextInput label="Date" type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
            <NumberInput label={`Weight lifted (${u})`} min={1} step="0.5" value={weight} onChange={setWeight} required />
            <NumberInput label="Reps" min={1} max={20} value={reps} onChange={setReps} required />
            <NumberInput label="RPE" min={5} max={10} step="0.5" value={rpe} onChange={setRpe} hint="10 = true max" />
          </div>
          <ErrorBox error={err} />
          <button className="btn primary" type="submit" disabled={busy}>{busy ? "Re-fitting…" : "Update my twin"}</button>
        </form>
      </Card>
      {res && <CalResult res={res} />}
    </div>
  );
}

function CalResult({ res }: { res: CalibrationResult }) {
  const u = useMe().profile.units;
  const rows: { k: keyof TwinParams; label: string; fmt: (v: number) => string }[] = [
    { k: "repConstant", label: "Rep constant (lower = you're stronger at singles than reps suggest)", fmt: (v) => v.toFixed(1) },
    { k: "fatigueHalfLifeDays", label: "Fatigue half-life (days)", fmt: (v) => v.toFixed(2) },
    { k: "fatigueGain", label: "Fatigue per unit of training", fmt: (v) => v.toFixed(3) },
    { k: "sleepSensitivity", label: "Sleep sensitivity", fmt: (v) => v.toFixed(2) },
    { k: "alcoholSensitivity", label: "Alcohol sensitivity", fmt: (v) => v.toFixed(2) },
    { k: "nutritionSensitivity", label: "Nutrition sensitivity", fmt: (v) => v.toFixed(2) },
  ];
  return (
    <Card title="What changed">
      <Notice level={Math.abs(res.surprise) < 2.5 ? "good" : "info"}>{res.message}</Notice>
      <div className="grid2">
        <div className="stat"><div className="k">Before</div><div className="v">{fmtW(res.before.e1rm, u)}</div></div>
        <div className="stat"><div className="k">After</div><div className="v">{fmtW(res.after.e1rm, u)}</div></div>
        <div className="stat"><div className="k">Surprise (actual − predicted)</div><div className={`v ${res.surprise >= 0 ? "delta-up" : "delta-down"}`}>{res.surprise >= 0 ? "+" : "−"}{fmtW(Math.abs(res.surprise), u)}</div></div>
      </div>
      <div className="tablewrap" style={{ marginTop: "0.75rem" }}>
        <table>
          <thead><tr><th>Personal parameter</th><th>Before</th><th>After</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.k}><td>{r.label}</td><td>{r.fmt(res.before.params[r.k] as number)}</td><td>{r.fmt(res.after.params[r.k] as number)}</td></tr>
            ))}
            <tr><td>Fitted on</td><td>{res.before.params.fittedOn} sets ({res.before.params.source})</td><td>{res.after.params.fittedOn} sets ({res.after.params.source})</td></tr>
          </tbody>
        </table>
      </div>
    </Card>
  );
}
