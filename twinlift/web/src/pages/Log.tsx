/**
 * Logging: training, food, sleep, wellness, body weight, injuries.
 * Each tab is a form + a recent-history list with edit/delete.
 * Weights are typed in the user's unit and converted to kg before sending.
 */
import { useState } from "react";
import type {
  BodyArea, BodyweightEntry, CardioEntry, CardioKind, Exercise, ExerciseEntry, FoodEstimate, Injury, MealEntry,
  SetEntry, SleepEntry, Supplement, Units, WellnessEntry, Workout,
} from "../../../shared/types";
import { BODY_AREAS, CARDIO_KINDS, EXERCISES, SUPPLEMENTS } from "../../../shared/types";
import { del, errorMessage, get, post, put, uploadMedia } from "../lib/api";
import { useMe } from "../lib/auth";
import { addDays, EXERCISE_LABEL, fmtDate, pretty, todayISO } from "../lib/format";
import { reencodeImage } from "../lib/image";
import { fmtW, fromDisplay, inputValue } from "../lib/units";
import { useAsync } from "../lib/useAsync";
import { Card, Empty, ErrorBox, Notice, NumberInput, Select, Spinner, Tabs, TextArea, TextInput, Toggle } from "../components/ui";
import { Icon } from "../components/Icon";

type Tab = "workout" | "food" | "sleep" | "wellness" | "bodyweight" | "injuries";
const TABS: { id: Tab; label: string }[] = [
  { id: "workout", label: "Training" },
  { id: "food", label: "Food" },
  { id: "sleep", label: "Sleep" },
  { id: "wellness", label: "Stress & soreness" },
  { id: "bodyweight", label: "Body weight" },
  { id: "injuries", label: "Injuries" },
];

const range = () => `?from=${addDays(todayISO(), -30)}&to=${addDays(todayISO(), 1)}`;

export function Log() {
  const [tab, setTab] = useState<Tab>("workout");
  return (
    <div>
      <h1>Log</h1>
      <Tabs label="What to log" tabs={TABS} value={tab} onChange={setTab} />
      {tab === "workout" && <WorkoutTab />}
      {tab === "food" && <FoodTab />}
      {tab === "sleep" && <SleepTab />}
      {tab === "wellness" && <WellnessTab />}
      {tab === "bodyweight" && <BodyweightTab />}
      {tab === "injuries" && <InjuryTab />}
    </div>
  );
}

/* ------------------------------ training ------------------------------ */

const newSet = (): SetEntry => ({ weightKg: 0, reps: 5, rpe: null, isMaxAttempt: false, failed: false });
const newExercise = (exercise: Exercise = "squat"): ExerciseEntry => ({ exercise, customName: null, sets: [newSet()] });

function WorkoutTab() {
  const list = useAsync(() => get<Workout[]>(`/workouts${range()}`));
  const [editing, setEditing] = useState<Workout | null>(null);
  return (
    <>
      <WorkoutForm key={editing?.id ?? "new"} initial={editing} onSaved={() => { setEditing(null); void list.reload(); }} onCancel={editing ? () => setEditing(null) : undefined} />
      <Card title="Recent training">
        {list.loading ? <Spinner /> : <ErrorBox error={list.error} />}
        {list.data?.length === 0 && <Empty>No sessions in the last 30 days.</Empty>}
        <ul className="list">
          {list.data?.map((w) => (
            <li key={w.id}>
              <div>
                <strong>{fmtDate(w.date, { weekday: "short", month: "short", day: "numeric" })}</strong>
                <div className="small muted">
                  {w.exercises.map((e) => `${e.exercise === "other" ? e.customName : EXERCISE_LABEL[e.exercise]} ${e.sets.length}×`).join(" · ")}
                  {w.cardio.length > 0 && ` · ${w.cardio.map((c) => `${pretty(c.kind)} ${c.minutes}′`).join(", ")}`}
                </div>
              </div>
              <RowActions onEdit={() => { setEditing(w); window.scrollTo({ top: 0, behavior: "smooth" }); }} onDelete={async () => { await del(`/workouts/${w.id}`); void list.reload(); }} />
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}

function WorkoutForm({ initial, onSaved, onCancel }: { initial: Workout | null; onSaved: () => void; onCancel?: () => void }) {
  const u = useMe().profile.units;
  const [date, setDate] = useState(initial?.date ?? todayISO());
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [exercises, setExercises] = useState<ExerciseEntry[]>(initial?.exercises ?? [newExercise()]);
  const [cardio, setCardio] = useState<CardioEntry[]>(initial?.cardio ?? []);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState(false);

  const updEx = (i: number, patch: Partial<ExerciseEntry>) => setExercises((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const updSet = (i: number, k: number, patch: Partial<SetEntry>) =>
    setExercises((xs) => xs.map((x, j) => (j === i ? { ...x, sets: x.sets.map((s, m) => (m === k ? { ...s, ...patch } : s)) } : x)));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setOk(false);
    const clean = exercises
      .map((x) => ({ ...x, customName: x.exercise === "other" ? (x.customName ?? "").trim() || "Other" : null, sets: x.sets.filter((s) => s.reps > 0) }))
      .filter((x) => x.sets.length > 0);
    if (!clean.length && !cardio.length) return setErr("Add at least one set or a cardio entry.");
    const body = { date, notes: notes.trim() || null, exercises: clean, cardio };
    try {
      if (initial) await put(`/workouts/${initial.id}`, body);
      else await post("/workouts", body);
      setOk(true);
      if (!initial) { setExercises([newExercise()]); setCardio([]); setNotes(""); }
      onSaved();
    } catch (ex) {
      setErr(errorMessage(ex));
    }
  };

  return (
    <Card title={initial ? "Edit session" : "Log a session"}>
      <form onSubmit={save}>
        <TextInput label="Date" type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} required />
        {exercises.map((x, i) => (
          <div className="exercise-block" key={i}>
            <div className="row between">
              <div style={{ flex: 1, minWidth: 180 }}>
                <Select label={`Exercise ${i + 1}`} value={x.exercise} onChange={(e) => updEx(i, { exercise: e.target.value as Exercise })}>
                  {EXERCISES.map((ex) => <option key={ex} value={ex}>{EXERCISE_LABEL[ex]}</option>)}
                </Select>
              </div>
              {x.exercise === "other" && (
                <div style={{ flex: 1, minWidth: 160 }}>
                  <TextInput label="Name" value={x.customName ?? ""} maxLength={60} onChange={(e) => updEx(i, { customName: e.target.value })} />
                </div>
              )}
              <button type="button" className="iconbtn" aria-label={`Remove exercise ${i + 1}`} onClick={() => setExercises((xs) => xs.filter((_, j) => j !== i))}><Icon name="trash" /></button>
            </div>
            {x.sets.map((s, k) => (
              <div className="set-row" key={k}>
                <NumberInput label={`Set ${k + 1} (${u})`} min={0} step="0.5" value={s.weightKg ? Number(inputValue(s.weightKg, u)) : ""} onChange={(v) => updSet(i, k, { weightKg: v == null ? 0 : fromDisplay(v, u) })} />
                <NumberInput label="Reps" min={0} max={100} step="1" value={s.reps} onChange={(v) => updSet(i, k, { reps: v ?? 0 })} />
                <NumberInput label="RPE" min={5} max={10} step="0.5" value={s.rpe ?? ""} onChange={(v) => updSet(i, k, { rpe: v })} />
                <label className="chk"><input type="checkbox" checked={!!s.isMaxAttempt} onChange={(e) => updSet(i, k, { isMaxAttempt: e.target.checked })} /> Max</label>
                <button type="button" className="iconbtn" aria-label={`Remove set ${k + 1}`} onClick={() => updEx(i, { sets: x.sets.filter((_, m) => m !== k) })}><Icon name="trash" /></button>
              </div>
            ))}
            <div className="row">
              <button type="button" className="btn small" onClick={() => updEx(i, { sets: [...x.sets, { ...(x.sets[x.sets.length - 1] ?? newSet()), isMaxAttempt: false }] })}>+ Set (copy last)</button>
            </div>
          </div>
        ))}
        <div className="row">
          <button type="button" className="btn small" onClick={() => setExercises((xs) => [...xs, newExercise("bench")])}>+ Exercise</button>
          <button type="button" className="btn small" onClick={() => setCardio((c) => [...c, { kind: "walk", minutes: 30, avgHr: null, distanceKm: null }])}>+ Cardio / steps</button>
        </div>
        {cardio.map((c, i) => (
          <div className="exercise-block" key={`c${i}`} style={{ marginTop: "0.75rem" }}>
            <div className="grid2">
              <Select label="Cardio" value={c.kind} onChange={(e) => setCardio((cs) => cs.map((x, j) => (j === i ? { ...x, kind: e.target.value as CardioKind } : x)))}>
                {CARDIO_KINDS.map((k) => <option key={k} value={k}>{pretty(k)}</option>)}
              </Select>
              <NumberInput label="Minutes" min={0} max={600} value={c.minutes} onChange={(v) => setCardio((cs) => cs.map((x, j) => (j === i ? { ...x, minutes: v ?? 0 } : x)))} />
              <NumberInput label="Avg heart rate" min={40} max={220} value={c.avgHr ?? ""} onChange={(v) => setCardio((cs) => cs.map((x, j) => (j === i ? { ...x, avgHr: v } : x)))} />
              <NumberInput label="Distance (km)" min={0} step="0.1" value={c.distanceKm ?? ""} onChange={(v) => setCardio((cs) => cs.map((x, j) => (j === i ? { ...x, distanceKm: v } : x)))} />
            </div>
            <button type="button" className="btn small ghost" onClick={() => setCardio((cs) => cs.filter((_, j) => j !== i))}>Remove</button>
          </div>
        ))}
        <TextArea label="Notes" value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
        <p className="hint">Tip: RPE (how hard the set felt, 10 = nothing left) makes your twin far more accurate. Tick “Max” for a true 1RM attempt.</p>
        <ErrorBox error={err} />
        {ok && <Notice level="good">Saved. Your twin is updated.</Notice>}
        <div className="row">
          <button className="btn primary" type="submit">{initial ? "Save changes" : "Save session"}</button>
          {onCancel && <button className="btn ghost" type="button" onClick={onCancel}>Cancel</button>}
        </div>
      </form>
    </Card>
  );
}

/* -------------------------------- food -------------------------------- */

function FoodTab() {
  const list = useAsync(() => get<MealEntry[]>(`/meals${range()}`));
  const ai = useAsync(() => get<{ enabled: boolean; consent: boolean }>("/ai/status"));
  const [editing, setEditing] = useState<MealEntry | null>(null);
  const byDay = new Map<string, MealEntry[]>();
  for (const m of list.data ?? []) byDay.set(m.date, [...(byDay.get(m.date) ?? []), m]);
  return (
    <>
      <MealForm key={editing?.id ?? "new"} initial={editing} aiReady={!!(ai.data?.enabled && ai.data.consent)} aiAvailable={!!ai.data?.enabled} onSaved={() => { setEditing(null); void list.reload(); }} onCancel={editing ? () => setEditing(null) : undefined} />
      <Card title="Recent food">
        {list.loading && <Spinner />}
        <ErrorBox error={list.error} />
        {list.data?.length === 0 && <Empty>No meals logged yet.</Empty>}
        {[...byDay.entries()].map(([d, meals]) => {
          const tot = meals.reduce((a, m) => ({ kcal: a.kcal + m.calories, p: a.p + m.proteinG, alc: a.alc + m.alcoholDrinks }), { kcal: 0, p: 0, alc: 0 });
          return (
            <div key={d}>
              <h3>{fmtDate(d, { weekday: "short", month: "short", day: "numeric" })} <span className="small muted num">· {Math.round(tot.kcal)} kcal · {Math.round(tot.p)} g protein{tot.alc ? ` · ${tot.alc} drinks` : ""}</span></h3>
              <ul className="list">
                {meals.map((m) => (
                  <li key={m.id}>
                    <div>
                      <strong>{m.name}</strong> {m.source === "ai" && <span className="pill">AI estimate</span>}
                      <div className="small muted num">{m.calories} kcal · P {m.proteinG} · C {m.carbsG} · F {m.fatG}{m.alcoholDrinks ? ` · ${m.alcoholDrinks} drinks` : ""}{m.supplements.length ? ` · ${m.supplements.map(pretty).join(", ")}` : ""}</div>
                    </div>
                    <RowActions onEdit={() => setEditing(m)} onDelete={async () => { await del(`/meals/${m.id}`); void list.reload(); }} />
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </Card>
    </>
  );
}

function MealForm({ initial, aiReady, aiAvailable, onSaved, onCancel }: { initial: MealEntry | null; aiReady: boolean; aiAvailable: boolean; onSaved: () => void; onCancel?: () => void }) {
  const [m, setM] = useState({
    date: initial?.date ?? todayISO(),
    name: initial?.name ?? "",
    calories: initial?.calories ?? (null as number | null),
    proteinG: initial?.proteinG ?? (null as number | null),
    carbsG: initial?.carbsG ?? (null as number | null),
    fatG: initial?.fatG ?? (null as number | null),
    alcoholDrinks: initial?.alcoholDrinks ?? 0,
    supplements: initial?.supplements ?? ([] as Supplement[]),
    photoId: initial?.photoId ?? (null as string | null),
    source: initial?.source ?? ("manual" as "manual" | "ai"),
  });
  const [err, setErr] = useState<string | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const set = <K extends keyof typeof m>(k: K, v: (typeof m)[K]) => setM((x) => ({ ...x, [k]: v }));

  const estimate = async (file: File) => {
    setErr(null);
    setEstimating(true);
    try {
      const jpeg = await reencodeImage(file, 1600);
      const media = await uploadMedia(jpeg, "image");
      const est = await post<FoodEstimate>("/ai/food-estimate", { mediaId: media.id });
      setM((x) => ({
        ...x, photoId: media.id, source: "ai", name: x.name || est.name, calories: est.calories, proteinG: est.proteinG,
        carbsG: est.carbsG, fatG: est.fatG, alcoholDrinks: est.alcoholDrinks,
      }));
      setNote(`AI estimate (confidence ${Math.round(est.confidence * 100)}%). ${est.notes} Check and adjust before saving.`);
    } catch (ex) {
      setErr(errorMessage(ex));
    } finally {
      setEstimating(false);
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    const body = { ...m, name: m.name.trim() || "Meal", calories: m.calories ?? 0, proteinG: m.proteinG ?? 0, carbsG: m.carbsG ?? 0, fatG: m.fatG ?? 0 };
    try {
      if (initial) await put(`/meals/${initial.id}`, body);
      else await post("/meals", body);
      if (!initial) setM((x) => ({ ...x, name: "", calories: null, proteinG: null, carbsG: null, fatG: null, alcoholDrinks: 0, photoId: null, source: "manual" }));
      setNote(null);
      onSaved();
    } catch (ex) {
      setErr(errorMessage(ex));
    }
  };

  return (
    <Card title={initial ? "Edit meal" : "Log food & drink"}>
      <form onSubmit={save}>
        {aiReady ? (
          <div className="field">
            <label htmlFor="meal-photo">Estimate from a photo</label>
            <input id="meal-photo" type="file" accept="image/*" capture="environment" disabled={estimating} onChange={(e) => e.target.files?.[0] && estimate(e.target.files[0])} />
            <p className="hint">The photo is stripped of location data, then sent to the AI service to estimate calories. You can edit the result.</p>
          </div>
        ) : aiAvailable ? (
          <p className="hint">Want photo-based estimates? Turn on AI features in Settings.</p>
        ) : null}
        {estimating && <Spinner label="Estimating…" />}
        {note && <Notice level="info">{note}</Notice>}
        <div className="grid2">
          <TextInput label="Date" type="date" value={m.date} max={todayISO()} onChange={(e) => set("date", e.target.value)} required />
          <TextInput label="What" value={m.name} maxLength={120} placeholder="e.g. Chicken rice bowl" onChange={(e) => set("name", e.target.value)} />
          <NumberInput label="Calories (kcal)" min={0} max={10000} value={m.calories} onChange={(v) => set("calories", v)} />
          <NumberInput label="Protein (g)" min={0} max={1000} value={m.proteinG} onChange={(v) => set("proteinG", v)} />
          <NumberInput label="Carbs (g)" min={0} max={2000} value={m.carbsG} onChange={(v) => set("carbsG", v)} />
          <NumberInput label="Fat (g)" min={0} max={1000} value={m.fatG} onChange={(v) => set("fatG", v)} />
          <NumberInput label="Alcohol (standard drinks)" min={0} max={40} step="0.5" value={m.alcoholDrinks} onChange={(v) => set("alcoholDrinks", v ?? 0)} hint="1 drink ≈ 1 beer, 1 glass of wine or 1 shot." />
        </div>
        <fieldset className="field" style={{ border: "none", padding: 0 }}>
          <legend className="small muted" style={{ fontWeight: 600, marginBottom: 6 }}>Supplements taken</legend>
          <div className="chips">
            {SUPPLEMENTS.map((s) => (
              <label key={s} className="chip">
                <input type="checkbox" checked={m.supplements.includes(s)} onChange={(e) => set("supplements", e.target.checked ? [...m.supplements, s] : m.supplements.filter((x) => x !== s))} />
                {pretty(s)}
              </label>
            ))}
          </div>
        </fieldset>
        <ErrorBox error={err} />
        <div className="row">
          <button className="btn primary" type="submit" disabled={estimating}>{initial ? "Save changes" : "Save"}</button>
          {onCancel && <button className="btn ghost" type="button" onClick={onCancel}>Cancel</button>}
        </div>
      </form>
    </Card>
  );
}

/* ------------------------------- sleep -------------------------------- */

function SleepTab() {
  const list = useAsync(() => get<SleepEntry[]>(`/sleep${range()}`));
  const [date, setDate] = useState(todayISO());
  const [hours, setHours] = useState<number | null>(7.5);
  const [quality, setQuality] = useState(3);
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <Card title="Last night's sleep">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setErr(null);
            try {
              await post("/sleep", { date, hours: hours ?? 0, quality });
              void list.reload();
            } catch (ex) { setErr(errorMessage(ex)); }
          }}
        >
          <div className="grid2">
            <TextInput label="Woke up on" type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
            <NumberInput label="Hours slept" min={0} max={16} step="0.25" value={hours} onChange={setHours} />
            <Select label="Quality" value={quality} onChange={(e) => setQuality(Number(e.target.value))}>
              {[1, 2, 3, 4, 5].map((q) => <option key={q} value={q}>{q} – {["terrible", "poor", "okay", "good", "great"][q - 1]}</option>)}
            </Select>
          </div>
          <p className="hint">Sleep is one of the strongest recovery levers in your twin. One entry per night; saving again replaces it.</p>
          <ErrorBox error={err} />
          <button className="btn primary" type="submit">Save</button>
        </form>
      </Card>
      <SimpleHistory
        title="Recent sleep"
        state={list}
        render={(s) => <><strong>{fmtDate(s.date, { weekday: "short", month: "short", day: "numeric" })}</strong> <span className="muted num">{s.hours} h · quality {s.quality}/5</span></>}
        onEdit={(s) => { setDate(s.date); setHours(s.hours); setQuality(s.quality); }}
        onDelete={(s) => del(`/sleep/${s.id}`)}
      />
    </>
  );
}

/* ------------------------------ wellness ------------------------------ */

function WellnessTab() {
  const list = useAsync(() => get<WellnessEntry[]>(`/wellness${range()}`));
  const [date, setDate] = useState(todayISO());
  const [stress, setStress] = useState(3);
  const [soreness, setSoreness] = useState(2);
  const [steps, setSteps] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const label5 = (v: number, words: string[]) => `${v} – ${words[v - 1]}`;
  return (
    <>
      <Card title="How do you feel today?">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setErr(null);
            try {
              await post("/wellness", { date, stress, soreness, steps });
              void list.reload();
            } catch (ex) { setErr(errorMessage(ex)); }
          }}
        >
          <div className="grid2">
            <TextInput label="Date" type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
            <Select label="Life stress" value={stress} onChange={(e) => setStress(Number(e.target.value))}>
              {[1, 2, 3, 4, 5].map((v) => <option key={v} value={v}>{label5(v, ["calm", "low", "normal", "high", "very high"])}</option>)}
            </Select>
            <Select label="Muscle soreness" value={soreness} onChange={(e) => setSoreness(Number(e.target.value))}>
              {[1, 2, 3, 4, 5].map((v) => <option key={v} value={v}>{label5(v, ["fresh", "slight", "moderate", "sore", "very sore"])}</option>)}
            </Select>
            <NumberInput label="Steps" min={0} max={100000} step="100" value={steps} onChange={setSteps} />
          </div>
          <ErrorBox error={err} />
          <button className="btn primary" type="submit">Save</button>
        </form>
      </Card>
      <SimpleHistory
        title="Recent days"
        state={list}
        render={(w) => <><strong>{fmtDate(w.date, { weekday: "short", month: "short", day: "numeric" })}</strong> <span className="muted num">stress {w.stress}/5 · soreness {w.soreness}/5{w.steps ? ` · ${w.steps.toLocaleString()} steps` : ""}</span></>}
        onEdit={(w) => { setDate(w.date); setStress(w.stress); setSoreness(w.soreness); setSteps(w.steps ?? null); }}
        onDelete={(w) => del(`/wellness/${w.id}`)}
      />
    </>
  );
}

/* ----------------------------- body weight ---------------------------- */

function BodyweightTab() {
  const u = useMe().profile.units;
  const list = useAsync(() => get<BodyweightEntry[]>(`/bodyweight?from=${addDays(todayISO(), -120)}&to=${addDays(todayISO(), 1)}`));
  const [date, setDate] = useState(todayISO());
  const [w, setW] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <Card title="Body weight">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (w == null) return;
            setErr(null);
            try {
              await post("/bodyweight", { date, kg: fromDisplay(w, u) });
              void list.reload();
            } catch (ex) { setErr(errorMessage(ex)); }
          }}
        >
          <div className="grid2">
            <TextInput label="Date" type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
            <NumberInput label={`Weight (${u})`} min={20} max={700} step="0.1" value={w} onChange={setW} required />
          </div>
          <ErrorBox error={err} />
          <button className="btn primary" type="submit">Save</button>
        </form>
      </Card>
      <SimpleHistory
        title="History"
        state={list}
        render={(b) => <><strong>{fmtDate(b.date)}</strong> <span className="muted num">{fmtW(b.kg, u)}</span></>}
        onEdit={(b) => { setDate(b.date); setW(Number(inputValue(b.kg, u))); }}
        onDelete={(b) => del(`/bodyweight/${b.id}`)}
      />
    </>
  );
}

/* ------------------------------ injuries ------------------------------ */

function InjuryTab() {
  const list = useAsync(() => get<Injury[]>("/injuries"));
  const blank = { area: "lower_back" as BodyArea, side: "na" as Injury["side"], severity: 2, startDate: todayISO(), endDate: null as string | null, notes: "" };
  const [f, setF] = useState(blank);
  const [editId, setEditId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const active = (list.data ?? []).filter((i) => !i.endDate);
  const resolved = (list.data ?? []).filter((i) => i.endDate);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    const body = { ...f, notes: f.notes.trim() || null, endDate: f.endDate || null };
    try {
      if (editId) await put(`/injuries/${editId}`, body);
      else await post("/injuries", body);
      setF(blank);
      setEditId(null);
      void list.reload();
    } catch (ex) { setErr(errorMessage(ex)); }
  };

  const row = (i: Injury) => (
    <li key={i.id}>
      <div>
        <strong>{pretty(i.area)}{i.side !== "na" ? ` (${i.side})` : ""}</strong> <span className="pill">severity {i.severity}/5</span>
        <div className="small muted">since {fmtDate(i.startDate)}{i.endDate ? ` · resolved ${fmtDate(i.endDate)}` : ""}{i.notes ? ` · ${i.notes}` : ""}</div>
      </div>
      <div className="row">
        {!i.endDate && <button className="btn small" onClick={async () => { await put(`/injuries/${i.id}`, { ...strip(i), endDate: todayISO() }); void list.reload(); }}>Mark healed</button>}
        <RowActions onEdit={() => { setEditId(i.id); setF({ area: i.area, side: i.side, severity: i.severity, startDate: i.startDate, endDate: i.endDate ?? null, notes: i.notes ?? "" }); }} onDelete={async () => { await del(`/injuries/${i.id}`); void list.reload(); }} />
      </div>
    </li>
  );

  return (
    <>
      <Card title={editId ? "Edit injury" : "Report an injury or niggle"}>
        <Notice level="warn">Sharp pain, numbness, tingling or pain that gets worse: stop and see a medical professional. The twin only adjusts training estimates.</Notice>
        <form onSubmit={save}>
          <div className="grid2">
            <Select label="Area" value={f.area} onChange={(e) => setF({ ...f, area: e.target.value as BodyArea })}>
              {BODY_AREAS.map((a) => <option key={a} value={a}>{pretty(a)}</option>)}
            </Select>
            <Select label="Side" value={f.side} onChange={(e) => setF({ ...f, side: e.target.value as Injury["side"] })}>
              {(["na", "left", "right", "both"] as const).map((s) => <option key={s} value={s}>{s === "na" ? "Not applicable" : pretty(s)}</option>)}
            </Select>
            <Select label="Severity" value={f.severity} onChange={(e) => setF({ ...f, severity: Number(e.target.value) })}>
              {[1, 2, 3, 4, 5].map((v) => <option key={v} value={v}>{v} – {["niggle", "mild", "moderate", "bad", "can't train it"][v - 1]}</option>)}
            </Select>
            <TextInput label="Started" type="date" value={f.startDate} max={todayISO()} onChange={(e) => setF({ ...f, startDate: e.target.value })} />
            {editId && <TextInput label="Healed on (optional)" type="date" value={f.endDate ?? ""} onChange={(e) => setF({ ...f, endDate: e.target.value || null })} />}
          </div>
          <TextArea label="Notes (private, encrypted)" value={f.notes} maxLength={1000} onChange={(e) => setF({ ...f, notes: e.target.value })} />
          <ErrorBox error={err} />
          <div className="row">
            <button className="btn primary" type="submit">{editId ? "Save changes" : "Save"}</button>
            {editId && <button className="btn ghost" type="button" onClick={() => { setEditId(null); setF(blank); }}>Cancel</button>}
          </div>
        </form>
      </Card>
      <Card title="Active">
        {list.loading && <Spinner />}
        {active.length === 0 && !list.loading && <Empty>No active injuries. Nice.</Empty>}
        <ul className="list">{active.map(row)}</ul>
      </Card>
      {resolved.length > 0 && <Card title="Resolved"><ul className="list">{resolved.map(row)}</ul></Card>}
    </>
  );
}

const strip = (i: Injury) => ({ area: i.area, side: i.side, severity: i.severity, startDate: i.startDate, endDate: i.endDate ?? null, notes: i.notes ?? null });

/* ------------------------------- helpers ------------------------------ */

function RowActions({ onEdit, onDelete }: { onEdit: () => void; onDelete: () => Promise<void> }) {
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="row">
      <button className="btn small ghost" onClick={onEdit}>Edit</button>
      <button
        className="btn small danger"
        onClick={async () => {
          if (!confirm("Delete this entry?")) return;
          try { await onDelete(); } catch (e) { setErr(errorMessage(e)); }
        }}
      >
        Delete
      </button>
      {err && <span className="small" role="alert">{err}</span>}
    </div>
  );
}

function SimpleHistory<T extends { id: string }>({ title, state, render, onEdit, onDelete }: {
  title: string;
  state: { data: T[] | null; loading: boolean; error: string | null; reload: () => Promise<void> };
  render: (x: T) => React.ReactNode;
  onEdit: (x: T) => void;
  onDelete: (x: T) => Promise<unknown>;
}) {
  return (
    <Card title={title}>
      {state.loading && <Spinner />}
      <ErrorBox error={state.error} />
      {state.data?.length === 0 && <Empty>Nothing logged yet.</Empty>}
      <ul className="list">
        {state.data?.map((x) => (
          <li key={x.id}>
            <div>{render(x)}</div>
            <RowActions onEdit={() => { onEdit(x); window.scrollTo({ top: 0, behavior: "smooth" }); }} onDelete={async () => { await onDelete(x); await state.reload(); }} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

// Re-exported so other pages (simulator) can reuse the set editor typings if needed.
export type { Units };
export { Toggle };
