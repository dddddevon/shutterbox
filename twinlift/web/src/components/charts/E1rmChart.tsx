/**
 * The twin's main chart: predicted 1RM over time.
 *  - line = predicted 1RM (solid for history, dashed for the forecast)
 *  - shaded band = 95% interval (how sure the twin is)
 *  - dots = 1RMs implied by sets you actually did; ringed dots = max attempts
 *  - optional second line (what-if scenario vs. your usual habits)
 * Hover/drag (or arrow keys) moves a crosshair; the tooltip lists every series at that day.
 * A table view below keeps every number reachable without the chart.
 */
import { useMemo, useState } from "react";
import type { Observation, TwinPoint, Units } from "../../../../shared/types";
import { fmtDate, todayISO } from "../../lib/format";
import { fmtW, toDisplay } from "../../lib/units";
import { ticks, useWidth } from "./useWidth";

interface Props {
  series: TwinPoint[];
  observations?: Observation[];
  compare?: { label: string; points: TwinPoint[] };
  seriesLabel?: string;
  units: Units;
  height?: number;
  title: string;
}

const M = { top: 12, right: 14, bottom: 26, left: 44 };
const t = (iso: string) => new Date(iso + "T12:00:00").getTime();

export function E1rmChart({ series, observations = [], compare, seriesLabel = "Predicted 1RM", units, height = 260, title }: Props) {
  const [wrapRef, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const today = todayISO();

  const geo = useMemo(() => {
    if (series.length === 0) return null;
    const x0 = t(series[0]!.date);
    const x1 = t(series[series.length - 1]!.date);
    const vals: number[] = [];
    for (const p of series) vals.push(p.low, p.high);
    for (const o of observations) vals.push(o.e1rm);
    for (const p of compare?.points ?? []) vals.push(p.e1rm);
    let lo = Math.min(...vals.map((v) => toDisplay(v, units)));
    let hi = Math.max(...vals.map((v) => toDisplay(v, units)));
    const pad = Math.max(2, (hi - lo) * 0.08);
    lo -= pad;
    hi += pad;
    const iw = width - M.left - M.right;
    const ih = height - M.top - M.bottom;
    const sx = (iso: string) => M.left + ((t(iso) - x0) / Math.max(1, x1 - x0)) * iw;
    const sy = (kg: number) => M.top + (1 - (toDisplay(kg, units) - lo) / (hi - lo)) * ih;
    const line = (pts: TwinPoint[]) => pts.map((p, i) => `${i ? "L" : "M"}${sx(p.date).toFixed(1)},${sy(p.e1rm).toFixed(1)}`).join("");
    const band =
      series.map((p, i) => `${i ? "L" : "M"}${sx(p.date).toFixed(1)},${sy(p.high).toFixed(1)}`).join("") +
      [...series].reverse().map((p) => `L${sx(p.date).toFixed(1)},${sy(p.low).toFixed(1)}`).join("") + "Z";
    const hist = series.filter((p) => !p.forecast);
    const fc = series.filter((p, i) => p.forecast || (series[i + 1]?.forecast ?? false));
    const yt = ticks(lo, hi, 4);
    const nx = Math.max(2, Math.min(6, Math.floor(iw / 90)));
    const xt = Array.from({ length: nx }, (_, i) => series[Math.round((i / (nx - 1)) * (series.length - 1))]!.date);
    return { sx, sy, line, band, hist, fc, yt, xt, lo, hi, iw, ih, x0, x1 };
  }, [series, observations, compare, units, width, height]);

  if (!geo) return <div ref={wrapRef} className="empty">No data yet. Log a squat, bench or deadlift session to start your twin.</div>;

  const { sx, sy, line, band, hist, fc, yt, xt } = geo;
  const hp = hover != null ? series[hover] : null;
  const cmp = hp && compare ? compare.points.find((p) => p.date === hp.date) : undefined;
  const obsOnDay = hp ? observations.filter((o) => o.date === hp.date) : [];

  // Snap the crosshair to the nearest day.
  const onMove = (clientX: number, rect: DOMRect) => {
    const x = ((clientX - rect.left) / rect.width) * width;
    let best = 0, bd = Infinity;
    series.forEach((p, i) => { const d = Math.abs(sx(p.date) - x); if (d < bd) { bd = d; best = i; } });
    setHover(best);
  };
  const todayIn = t(today) >= geo.x0 && t(today) <= geo.x1;

  return (
    <div className="chart-wrap" ref={wrapRef}>
      <svg
        className="chart"
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`${title}. Use left and right arrow keys to read values.`}
        tabIndex={0}
        onPointerMove={(e) => onMove(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerDown={(e) => onMove(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerLeave={() => setHover(null)}
        onBlur={() => setHover(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") setHover((h) => Math.max(0, (h ?? series.length) - 1));
          if (e.key === "ArrowRight") setHover((h) => Math.min(series.length - 1, (h ?? -1) + 1));
        }}
      >
        <g className="grid">
          {yt.map((v) => <line key={v} x1={M.left} x2={width - M.right} y1={sy(v * (units === "lb" ? 0.45359237 : 1))} y2={sy(v * (units === "lb" ? 0.45359237 : 1))} />)}
        </g>
        {yt.map((v) => (
          <text key={v} x={M.left - 6} y={sy(v * (units === "lb" ? 0.45359237 : 1)) + 4} textAnchor="end">{v}</text>
        ))}
        {xt.map((d, i) => (
          <text key={d + i} x={sx(d)} y={height - 8} textAnchor={i === 0 ? "start" : i === xt.length - 1 ? "end" : "middle"}>{fmtDate(d)}</text>
        ))}
        {/* forecast region: a faint surface tint so the future reads as "not yet real" */}
        {fc.length > 0 && <rect x={sx(fc[0]!.date)} y={M.top} width={sx(series[series.length - 1]!.date) - sx(fc[0]!.date)} height={geo.ih} fill="var(--surface-2)" />}
        <path d={band} fill="var(--series-1-band)" stroke="none" />
        {compare && <path d={line(compare.points)} fill="none" stroke="var(--series-2)" strokeWidth={2} strokeDasharray="6 4" />}
        <path d={line(hist)} fill="none" stroke="var(--series-1)" strokeWidth={2} strokeLinejoin="round" />
        {fc.length > 1 && <path d={line(fc)} fill="none" stroke="var(--series-1)" strokeWidth={2} strokeDasharray="4 4" />}
        {todayIn && (
          <g>
            <line x1={sx(today)} x2={sx(today)} y1={M.top} y2={M.top + geo.ih} stroke="var(--text-secondary)" strokeDasharray="2 3" />
            <text x={sx(today) + 4} y={M.top + 10}>today</text>
          </g>
        )}
        {observations.map((o, i) => (
          <circle
            key={i}
            cx={sx(o.date)}
            cy={sy(o.e1rm)}
            r={o.isMaxAttempt ? 5.5 : 4}
            fill={o.isMaxAttempt ? "var(--surface-1)" : "var(--series-1)"}
            stroke={o.isMaxAttempt ? "var(--series-1)" : "var(--surface-1)"}
            strokeWidth={2}
          />
        ))}
        {hp && (
          <g pointerEvents="none">
            <line x1={sx(hp.date)} x2={sx(hp.date)} y1={M.top} y2={M.top + geo.ih} stroke="var(--text-secondary)" />
            <circle cx={sx(hp.date)} cy={sy(hp.e1rm)} r={5} fill="var(--series-1)" stroke="var(--surface-1)" strokeWidth={2} />
          </g>
        )}
      </svg>
      {hp && (
        <div className="tooltip" style={{ left: Math.min(width - 190, Math.max(0, sx(hp.date) + 10)), top: 8 }}>
          <div>{fmtDate(hp.date, { weekday: "short", month: "short", day: "numeric" })}{hp.forecast ? " · forecast" : ""}</div>
          <div><span className="key" style={{ background: "var(--series-1)" }} /><strong>{fmtW(hp.e1rm, units)}</strong> {seriesLabel}</div>
          <div className="muted small">95%: {fmtW(hp.low, units, { digits: 0 })}–{fmtW(hp.high, units, { digits: 0 })} · readiness {Math.round(hp.readiness)}</div>
          {cmp && <div><span className="key" style={{ background: "var(--series-2)" }} /><strong>{fmtW(cmp.e1rm, units)}</strong> {compare!.label}</div>}
          {obsOnDay.map((o, i) => (
            <div key={i} className="small">● {fmtW(o.weightKg, units)} × {o.reps}{o.rpe ? ` @${o.rpe}` : ""} → {fmtW(o.e1rm, units)}{o.isMaxAttempt ? " (max)" : ""}</div>
          ))}
        </div>
      )}
      <div className="legend">
        <span><span className="sw" style={{ background: "var(--series-1)" }} />{seriesLabel}</span>
        <span><span className="sw" style={{ background: "var(--series-1-band)", height: 10 }} />95% range</span>
        {compare && <span><span className="sw" style={{ background: "var(--series-2)" }} />{compare.label}</span>}
        {observations.length > 0 && <span><span className="dot" style={{ background: "var(--series-1)" }} />From your sets</span>}
        {observations.some((o) => o.isMaxAttempt) && <span><span className="dot" style={{ border: "2px solid var(--series-1)" }} />Max attempt</span>}
        {fc.length > 0 && <span>Shaded right side = forecast</span>}
      </div>
      <details className="tableview">
        <summary>Show as table</summary>
        <div className="tablewrap">
          <table>
            <thead><tr><th>Date</th><th>Predicted</th><th>Low</th><th>High</th><th>Readiness</th>{compare && <th>{compare.label}</th>}</tr></thead>
            <tbody>
              {series.filter((_, i) => i % Math.ceil(series.length / 40) === 0 || i === series.length - 1).map((p) => (
                <tr key={p.date}>
                  <td>{fmtDate(p.date)}{p.forecast ? " (f)" : ""}</td>
                  <td>{fmtW(p.e1rm, units)}</td><td>{fmtW(p.low, units)}</td><td>{fmtW(p.high, units)}</td><td>{Math.round(p.readiness)}</td>
                  {compare && <td>{fmtW(compare.points.find((c) => c.date === p.date)?.e1rm, units)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
