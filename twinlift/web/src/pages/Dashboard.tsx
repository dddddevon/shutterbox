/**
 * Dashboard: the digital twin at a glance.
 * Everything here comes from GET /api/twin; the model runs on the server.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import type { LiftTwin, MainLift, TwinResponse, Units } from "../../../shared/types";
import { MAIN_LIFTS } from "../../../shared/types";
import { get } from "../lib/api";
import { useMe } from "../lib/auth";
import { fmtDate, LIFT_LABEL } from "../lib/format";
import { fmtW, plateRound } from "../lib/units";
import { useAsync } from "../lib/useAsync";
import { Card, ErrorBox, Notice, Spinner, Tabs } from "../components/ui";
import { E1rmChart } from "../components/charts/E1rmChart";
import { FactorChart } from "../components/charts/FactorChart";
import { Readiness } from "../components/charts/Readiness";

const RANGES = [
  { id: "30", label: "30 days" },
  { id: "90", label: "90 days" },
  { id: "180", label: "6 months" },
  { id: "365", label: "1 year" },
] as const;
type Range = (typeof RANGES)[number]["id"];

export function Dashboard() {
  const me = useMe();
  const u = me.profile.units;
  const [range, setRange] = useState<Range>("90");
  const [lift, setLift] = useState<MainLift>("deadlift");
  const { data, error, loading } = useAsync(() => get<TwinResponse>(`/twin?days=${range}&forecast=21`), [range]);

  if (loading && !data) return <Spinner label="Running your twin…" />;
  if (error) return <ErrorBox error={error} />;
  if (!data) return null;
  const sel = data.lifts.find((l) => l.lift === lift) ?? data.lifts[0];
  const profileIncomplete = !me.profile.bodyweightKg || !me.profile.birthYear;

  return (
    <div>
      <div className="row between">
        <h1>Hi {me.profile.displayName.split(" ")[0]}</h1>
        <Link className="btn small primary" to="/log">+ Log</Link>
      </div>
      <div className="row mobile-only" style={{ marginBottom: "0.75rem" }}>
        <Link className="btn small" to="/simulate">What-if</Link>
        <Link className="btn small" to="/calibrate">Calibrate</Link>
        <Link className="btn small" to="/profile">Body &amp; profile</Link>
      </div>
      {profileIncomplete && <Notice level="info">Add your body weight and age in <Link to="/profile">Body &amp; profile</Link> so the twin can size recovery and nutrition correctly.</Notice>}
      {data.alerts.map((a, i) => <Notice key={i} level={a.level}>{a.message}</Notice>)}
      {data.dataCompleteness < 0.6 && (
        <Notice level="info">Only {Math.round(data.dataCompleteness * 100)}% of the last 14 days have sleep and food logged. The more you log, the narrower your twin's error bands get.</Notice>
      )}

      <div className="lift-cards">
        {MAIN_LIFTS.map((l) => {
          const lt = data.lifts.find((x) => x.lift === l);
          return <LiftCard key={l} lift={l} lt={lt} units={u} selected={l === lift} onSelect={() => setLift(l)} />;
        })}
      </div>

      {sel && (
        <>
          <Card title={`${LIFT_LABEL[sel.lift]}: predicted 1RM`} actions={<Tabs label="Chart range" tabs={RANGES.map((r) => ({ ...r }))} value={range} onChange={setRange} />}>
            <E1rmChart title={`${LIFT_LABEL[sel.lift]} predicted one-rep max over time`} series={sel.series} observations={sel.observations} units={u} />
            <p className="small muted">
              Model: {sel.params.source === "personal" ? `personalised on ${sel.params.fittedOn} of your sets` : "population defaults (log more sets or a max to personalise)"} ·
              rep constant {sel.params.repConstant.toFixed(1)} · fatigue half-life {sel.params.fatigueHalfLifeDays.toFixed(1)} d.{" "}
              <Link to="/calibrate">Lifted more or less than predicted? Calibrate.</Link>
            </p>
          </Card>

          <div className="grid3">
            <Card title="What's moving today's number">
              <FactorChart factors={sel.factors} units={u} />
            </Card>
            <Card title="Today's session">
              {sel.plan ? <Plan lt={sel} units={u} /> : <p className="muted">Log a few sessions to get a plan.</p>}
            </Card>
          </div>

          <Card title="What you can lift today" actions={<span className="small muted">weights per reps × effort (RPE)</span>}>
            <CapacityTable lt={sel} units={u} />
          </Card>
        </>
      )}
      <p className="small muted">{data.disclaimer}</p>
    </div>
  );
}

function LiftCard({ lift, lt, units, selected, onSelect }: { lift: MainLift; lt?: LiftTwin; units: Units; selected: boolean; onSelect: () => void }) {
  const t = lt?.today;
  return (
    <button className="lift-card" aria-pressed={selected} onClick={onSelect}>
      <div className="label">{LIFT_LABEL[lift]}</div>
      {t ? (
        <>
          <div className="hero">{fmtW(t.e1rm, units, { digits: 0 })}</div>
          <div className="small muted num">95%: {fmtW(t.low, units, { digits: 0 })} – {fmtW(t.high, units, { digits: 0 })}</div>
          <div style={{ margin: "0.5rem 0" }}><Readiness value={t.readiness} /></div>
          <div className="row between small">
            {lt?.trend28d != null ? (
              <span className={lt.trend28d >= 0 ? "delta-up" : "delta-down"}>
                {lt.trend28d >= 0 ? "▲" : "▼"} {fmtW(Math.abs(lt.trend28d), units)} / 28 d
              </span>
            ) : <span className="muted">trend: need more data</span>}
            {lt?.peakDate && <span className="muted">peak {fmtDate(lt.peakDate)}</span>}
          </div>
        </>
      ) : (
        <div className="muted small" style={{ marginTop: 8 }}>No {LIFT_LABEL[lift].toLowerCase()} logged yet.</div>
      )}
    </button>
  );
}

function Plan({ lt, units }: { lt: LiftTwin; units: Units }) {
  const p = lt.plan!;
  return (
    <div className="stack">
      <div className="grid2">
        <div className="stat"><div className="k">Top set</div><div className="v">{plateRound(p.topSet.weightKg, units)} × {p.topSet.reps}</div><div className="k">@ RPE {p.topSet.rpe}</div></div>
        <div className="stat"><div className="k">Back-off</div><div className="v">{p.backoff.sets} × {p.backoff.reps}</div><div className="k">{plateRound(p.backoff.weightKg, units)} {units} @ RPE {p.backoff.rpe}</div></div>
      </div>
      <div className="stat"><div className="k">Hard-set budget today</div><div className="v">{p.hardSetBudget} sets</div></div>
      <p className="small">{p.note}</p>
    </div>
  );
}

function CapacityTable({ lt, units }: { lt: LiftTwin; units: Units }) {
  if (!lt.capacityTable.length) return <p className="muted">No estimate yet.</p>;
  return (
    <div className="tablewrap">
      <table>
        <caption className="small muted" style={{ textAlign: "left", marginBottom: 4 }}>RPE 10 = nothing left; RPE 8 = 2 reps left in the tank. Rounded to loadable plates.</caption>
        <thead><tr><th>Reps</th><th>RPE 10</th><th>RPE 9</th><th>RPE 8</th><th>RPE 7</th></tr></thead>
        <tbody>
          {lt.capacityTable.map((r) => (
            <tr key={r.reps}>
              <td>{r.reps}</td>
              <td>{plateRound(r.rpe10, units)}</td><td>{plateRound(r.rpe9, units)}</td><td>{plateRound(r.rpe8, units)}</td><td>{plateRound(r.rpe7, units)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
