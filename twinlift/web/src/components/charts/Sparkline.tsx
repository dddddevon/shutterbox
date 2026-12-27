/** Small progress chart for shared posts (a snapshot, so it stays fixed after posting). */
import type { ChartSnapshot, Units } from "../../../../shared/types";
import { fmtDate, LIFT_LABEL } from "../../lib/format";
import { fmtW } from "../../lib/units";
import { useWidth } from "./useWidth";

export function Sparkline({ chart, units }: { chart: ChartSnapshot; units: Units }) {
  const [ref, width] = useWidth<HTMLDivElement>(400);
  const pts = chart.points;
  if (pts.length < 2) return null;
  const h = 120, m = 10;
  const ys = pts.map((p) => p.e1rm);
  const lo = Math.min(...ys), hi = Math.max(...ys);
  const sx = (i: number) => m + (i / (pts.length - 1)) * (width - 2 * m);
  const sy = (v: number) => m + (1 - (v - lo) / (hi - lo || 1)) * (h - 2 * m - 14);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${sx(i).toFixed(1)},${sy(p.e1rm).toFixed(1)}`).join("");
  const first = pts[0]!, last = pts[pts.length - 1]!;
  const gain = last.e1rm - first.e1rm;
  return (
    <div ref={ref} style={{ padding: "0 1rem 0.8rem" }}>
      <div className="row between small">
        <strong>{LIFT_LABEL[chart.lift]} predicted 1RM</strong>
        <span className={gain >= 0 ? "delta-up" : "delta-down"}>{gain >= 0 ? "▲" : "▼"} {fmtW(Math.abs(gain), units)}</span>
      </div>
      <svg className="chart" width={width} height={h} viewBox={`0 0 ${width} ${h}`} role="img" aria-label={`${LIFT_LABEL[chart.lift]} from ${fmtW(first.e1rm, units)} on ${fmtDate(first.date)} to ${fmtW(last.e1rm, units)} on ${fmtDate(last.date)}`}>
        <path d={d} fill="none" stroke="var(--series-1)" strokeWidth={2} strokeLinejoin="round" />
        <circle cx={sx(pts.length - 1)} cy={sy(last.e1rm)} r={4.5} fill="var(--series-1)" stroke="var(--surface-1)" strokeWidth={2} />
        <text x={m} y={h - 2}>{fmtDate(first.date)} · {fmtW(first.e1rm, units, { digits: 0 })}</text>
        <text x={width - m} y={h - 2} textAnchor="end">{fmtDate(last.date)} · {fmtW(last.e1rm, units, { digits: 0 })}</text>
      </svg>
    </div>
  );
}
