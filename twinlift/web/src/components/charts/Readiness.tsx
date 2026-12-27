/** Readiness meter: a status scale, so it carries an icon + word, never colour alone. */
export function Readiness({ value }: { value: number }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  const [label, color, icon] =
    v >= 85 ? ["Fresh", "var(--good)", "✓"] : v >= 70 ? ["OK", "var(--warning)", "•"] : ["Fatigued", "var(--critical)", "!"];
  return (
    <div>
      <div className="row between small"><span>Readiness</span><span><span aria-hidden="true">{icon}</span> {v} · {label}</span></div>
      <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={v} aria-label={`Readiness ${v} of 100, ${label}`}>
        <span style={{ width: `${v}%`, background: color }} />
      </div>
    </div>
  );
}
