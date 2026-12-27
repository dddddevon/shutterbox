/**
 * Diverging bars: how each lifestyle factor moved today's predicted 1RM versus a neutral day.
 * Blue = helping, red = hurting, gray zero line in the middle. Sorted by size so the
 * biggest lever is on top. The kg value is printed as text (not colour-only).
 */
import type { FactorContribution, Units } from "../../../../shared/types";
import { toDisplay } from "../../lib/units";
import { pretty } from "../../lib/format";
import { useState } from "react";
import { useWidth } from "./useWidth";

export function FactorChart({ factors, units }: { factors: FactorContribution[]; units: Units }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const rows = [...factors].sort((a, b) => Math.abs(b.deltaKg) - Math.abs(a.deltaKg));
  if (rows.length === 0) return <div ref={ref} className="empty">Log sleep and food for a few days to see what moves your strength.</div>;

  const rowH = 30, labelW = Math.min(130, width * 0.32), valW = 64;
  const max = Math.max(1, ...rows.map((r) => Math.abs(toDisplay(r.deltaKg, units))));
  const plotW = width - labelW - valW;
  const mid = labelW + plotW / 2;
  const scale = (v: number) => (v / max) * (plotW / 2 - 4);
  const h = rows.length * rowH + 4;

  return (
    <div className="chart-wrap" ref={ref}>
      <svg className="chart" width={width} height={h} viewBox={`0 0 ${width} ${h}`} role="img" aria-label="How each factor changed today's predicted 1RM">
        <line x1={mid} x2={mid} y1={0} y2={h} stroke="var(--neutral)" strokeWidth={1.5} />
        {rows.map((r, i) => {
          const v = toDisplay(r.deltaKg, units);
          const w = Math.abs(scale(v));
          const y = i * rowH + 6;
          const x = v >= 0 ? mid + 1 : mid - 1 - w;
          return (
            <g key={r.factor} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} tabIndex={0} onFocus={() => setHover(i)} onBlur={() => setHover(null)} aria-label={`${pretty(r.factor)}: ${v >= 0 ? "+" : ""}${v.toFixed(1)} ${units}. ${r.explanation}`}>
              <rect x={0} y={y - 4} width={width} height={rowH} fill="transparent" />
              <text x={labelW - 8} y={y + 13} textAnchor="end" style={{ fill: "var(--text-primary)" }}>{pretty(r.factor)}</text>
              <rect x={x} y={y + 2} width={Math.max(2, w)} height={rowH - 14} rx={4} fill={v >= 0 ? "var(--pos)" : "var(--neg)"} />
              <text x={width - 4} y={y + 13} textAnchor="end" className="num" style={{ fill: "var(--text-primary)" }}>{v >= 0 ? "+" : "−"}{Math.abs(v).toFixed(1)} {units}</text>
            </g>
          );
        })}
      </svg>
      {hover != null && rows[hover] && (
        <div className="tooltip" style={{ left: 8, top: hover * rowH + rowH + 4, whiteSpace: "normal", maxWidth: Math.min(320, width - 16) }}>
          {rows[hover]!.explanation}
        </div>
      )}
      <div className="legend">
        <span><span className="sw" style={{ background: "var(--pos)" }} />Helping</span>
        <span><span className="sw" style={{ background: "var(--neg)" }} />Holding you back</span>
      </div>
      <details className="tableview">
        <summary>Explanations</summary>
        <ul className="list">
          {rows.map((r) => <li key={r.factor}><span><strong>{pretty(r.factor)}</strong> — {r.explanation}</span></li>)}
        </ul>
      </details>
    </div>
  );
}
