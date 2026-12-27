/**
 * Form check.
 * 1. You pick a video (or record one). It stays on your device.
 * 2. MediaPipe pose tracking runs locally (WebAssembly) and measures each rep.
 * 3. The findings engine turns measurements into ROOT CAUSES (e.g. bracing loss) first,
 *    then the symptoms they explain, then accessories that fix them.
 * 4. Saving sends only the numbers (not the video) to the server, which re-runs the engine.
 */
import { useEffect, useRef, useState } from "react";
import type { CameraView, FormAnalysis, FormMetrics, FormReport, MainLift, SetEntry } from "../../../shared/types";
import { MAIN_LIFTS } from "../../../shared/types";
import { buildFormReport } from "../../../shared/form";
import { analyzeVideo, drawPose, type PoseFrame } from "../pose";
import { errorMessage, get, post, del } from "../lib/api";
import { useMe } from "../lib/auth";
import { fmtDate, LIFT_LABEL, todayISO } from "../lib/format";
import { fmtW, fromDisplay } from "../lib/units";
import { useAsync } from "../lib/useAsync";
import { AsyncButton, Card, Empty, ErrorBox, Notice, NumberInput, Select, Spinner } from "../components/ui";

export function FormCheck() {
  const me = useMe();
  const u = me.profile.units;
  const [lift, setLift] = useState<MainLift>("squat");
  const [view, setView] = useState<CameraView | "auto">("auto");
  const [weight, setWeight] = useState<number | null>(null);
  const [reps, setReps] = useState<number | null>(null);
  const [rpe, setRpe] = useState<number | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [frames, setFrames] = useState<PoseFrame[]>([]);
  const [metrics, setMetrics] = useState<FormMetrics | null>(null);
  const [localReport, setLocalReport] = useState<FormReport | null>(null);
  const [saved, setSaved] = useState<FormAnalysis | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const history = useAsync(() => get<FormAnalysis[]>("/form"));
  const ai = useAsync(() => get<{ enabled: boolean; consent: boolean }>("/ai/status"));
  const [viewing, setViewing] = useState<FormAnalysis | null>(null);

  // Object URLs hold the video in memory; release them when replaced or on unmount.
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const pick = (f: File | null) => {
    setFile(f);
    setUrl(f ? URL.createObjectURL(f) : null);
    setMetrics(null); setLocalReport(null); setSaved(null); setFrames([]); setErr(null);
  };

  const run = async () => {
    if (!file) return;
    setErr(null);
    setSaved(null);
    const ctrl = new AbortController();
    abort.current = ctrl;
    setProgress(0);
    try {
      const res = await analyzeVideo(file, { lift, view: view === "auto" ? undefined : view, onProgress: setProgress, signal: ctrl.signal });
      setFrames(res.frames);
      setMetrics(res.metrics);
      setLocalReport(buildFormReport(res.metrics, me.profile.anthropometry));
      if (res.metrics.estimatedRpe != null && rpe == null) setRpe(Math.round(res.metrics.estimatedRpe * 2) / 2);
      if (reps == null && res.metrics.reps.length) setReps(res.metrics.reps.length);
    } catch (e) {
      if (!ctrl.signal.aborted) setErr(errorMessage(e));
    } finally {
      setProgress(null);
      abort.current = null;
    }
  };

  const save = async () => {
    if (!metrics || !localReport) return;
    setErr(null);
    const set: SetEntry | null = weight && reps ? { weightKg: fromDisplay(weight, u), reps, rpe } : null;
    try {
      const r = await post<FormAnalysis>("/form", { date: todayISO(), lift, set, metrics, report: localReport });
      setSaved(r);
      void history.reload();
    } catch (e) { setErr(errorMessage(e)); }
  };

  const report = saved?.report ?? localReport;

  return (
    <div>
      <h1>Form check</h1>
      <Card title="1. Set up">
        <Notice level="info">
          Film from the <strong>side, at hip height</strong>, 3–4 m away, with your whole body and the bar in frame for every rep.
          Landscape works best. Good light, plain background. Front view is useful for knee cave and side-to-side shifts.
        </Notice>
        <div className="grid2">
          <Select label="Lift" value={lift} onChange={(e) => setLift(e.target.value as MainLift)}>
            {MAIN_LIFTS.map((l) => <option key={l} value={l}>{LIFT_LABEL[l]}</option>)}
          </Select>
          <Select label="Camera angle" value={view} onChange={(e) => setView(e.target.value as CameraView | "auto")}>
            <option value="auto">Detect automatically</option>
            <option value="side">Side</option>
            <option value="front">Front</option>
            <option value="45deg">45°</option>
          </Select>
          <NumberInput label={`Weight (${u}, optional)`} min={0} step="0.5" value={weight} onChange={setWeight} />
          <NumberInput label="Reps (optional)" min={1} max={30} value={reps} onChange={setReps} />
          <NumberInput label="RPE (optional)" min={5} max={10} step="0.5" value={rpe} onChange={setRpe} />
        </div>
        <div className="field">
          <label htmlFor="video">Video of one set</label>
          <input id="video" type="file" accept="video/*" capture="environment" onChange={(e) => pick(e.target.files?.[0] ?? null)} />
          <p className="hint">Analysed on this device. The video is not uploaded unless you choose to share it in a post.</p>
        </div>
        {progress == null ? (
          <button className="btn primary" disabled={!file} onClick={run}>Analyse</button>
        ) : (
          <div className="stack">
            <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} aria-label="Analysis progress">
              <span style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
            <div className="row between"><span className="small muted">Tracking your movement… {Math.round(progress * 100)}%</span><button className="btn small" onClick={() => abort.current?.abort()}>Cancel</button></div>
          </div>
        )}
        <ErrorBox error={err} />
      </Card>

      {url && <VideoOverlay url={url} frames={frames} />}

      {metrics && report && (
        <>
          {metrics.trackingQuality < 0.6 && <Notice level="warn">Tracking was weak ({Math.round(metrics.trackingQuality * 100)}% of frames). Results are less certain; try better light or a clearer side view.</Notice>}
          <ReportView report={report} metrics={metrics} units={u} />
          <Card>
            {!saved ? (
              <AsyncButton className="btn primary" onClick={save}>Save to my history</AsyncButton>
            ) : (
              <div className="stack">
                <Notice level="good">Saved. {saved.set ? "The set was also given to your twin." : ""}</Notice>
                {ai.data?.enabled && ai.data.consent && !saved.aiNarrative && (
                  <AsyncButton onClick={async () => { try { setSaved(await post<FormAnalysis>(`/form/${saved.id}/narrative`)); } catch (e) { setErr(errorMessage(e)); } }}>
                    Write AI coaching note
                  </AsyncButton>
                )}
                {saved.aiNarrative && <Narrative text={saved.aiNarrative} />}
              </div>
            )}
          </Card>
        </>
      )}

      <Card title="History">
        {history.loading && <Spinner />}
        {history.data?.length === 0 && <Empty>No saved form checks yet.</Empty>}
        <ul className="list">
          {history.data?.map((h) => (
            <li key={h.id}>
              <div>
                <strong>{LIFT_LABEL[h.lift]}</strong> <span className="muted small">{fmtDate(h.date)} · {h.metrics.reps.length} reps{h.set ? ` · ${fmtW(h.set.weightKg, u)}` : ""}</span>
                <div className="small">{h.report.findings.find((f) => f.kind === "root_cause")?.title ?? "No major issue found"}</div>
              </div>
              <div className="row">
                <button className="btn small" onClick={() => setViewing(viewing?.id === h.id ? null : h)}>{viewing?.id === h.id ? "Hide" : "View"}</button>
                <AsyncButton className="btn small danger" onClick={async () => { if (confirm("Delete this form check?")) { await del(`/form/${h.id}`); await history.reload(); } }}>Delete</AsyncButton>
              </div>
            </li>
          ))}
        </ul>
        {viewing && (
          <div style={{ marginTop: "1rem" }}>
            <ReportView report={viewing.report} metrics={viewing.metrics} units={u} />
            {viewing.aiNarrative && <Narrative text={viewing.aiNarrative} />}
          </div>
        )}
      </Card>
    </div>
  );
}

/** Plays the video with the tracked skeleton drawn on top, in sync with playback. */
function VideoOverlay({ url, frames }: { url: string; frames: PoseFrame[] }) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const v = video.current, c = canvas.current;
      if (v && c && frames.length) {
        if (c.width !== v.videoWidth) { c.width = v.videoWidth; c.height = v.videoHeight; }
        const ctx = c.getContext("2d");
        if (ctx) {
          ctx.clearRect(0, 0, c.width, c.height);
          // Binary search for the frame closest to the current playback time.
          const t = v.currentTime;
          let lo = 0, hi = frames.length - 1;
          while (lo < hi) { const mid = (lo + hi) >> 1; if (frames[mid]!.t < t) lo = mid + 1; else hi = mid; }
          const f = frames[lo];
          if (f && Math.abs(f.t - t) < 0.25) drawPose(ctx, f, c.width, c.height);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [frames]);

  return (
    <Card title={frames.length ? "2. Tracked movement" : "Preview"}>
      <div className="video-stage">
        <video ref={video} src={url} controls playsInline muted />
        <canvas ref={canvas} aria-hidden="true" />
      </div>
    </Card>
  );
}

function ReportView({ report, metrics, units }: { report: FormReport; metrics: FormMetrics; units: "kg" | "lb" }) {
  const roots = report.findings.filter((f) => f.kind === "root_cause");
  const symptoms = report.findings.filter((f) => f.kind === "symptom");
  const strengths = report.findings.filter((f) => f.kind === "strength");
  return (
    <>
      <Card title="3. What's really limiting you">
        <p>{report.summary}</p>
        {roots.length === 0 && <p className="muted">No clear root cause found in this set.</p>}
        {roots.map((f) => (
          <div className="finding root" key={f.id}>
            <h3>{f.title}</h3>
            <div className="conf">Confidence {Math.round(f.confidence * 100)}%</div>
            <p>{f.why}</p>
            {f.evidence.length > 0 && <><strong className="small">Evidence</strong><ul className="small">{f.evidence.map((e, i) => <li key={i}>{e}</li>)}</ul></>}
            {f.cues.length > 0 && <><strong className="small">Cues</strong><ul>{f.cues.map((c, i) => <li key={i}>{c}</li>)}</ul></>}
            {f.explains?.length ? <p className="small muted">Explains: {f.explains.map((id) => symptoms.find((s) => s.id === id)?.title ?? id).join(", ")}</p> : null}
          </div>
        ))}
        {report.weakPoints.length > 0 && <p><strong>Likely weak links:</strong> {report.weakPoints.join(", ")}</p>}
      </Card>

      {report.accessories.length > 0 && (
        <Card title="Accessories to fix it">
          <ul className="list">
            {report.accessories.map((a, i) => (
              <li key={i}><div><strong>{a.exercise}</strong> <span className="pill">{a.prescription}</span><div className="small muted">{a.reason}</div></div></li>
            ))}
          </ul>
        </Card>
      )}

      {(symptoms.length > 0 || strengths.length > 0) && (
        <Card title="What the video showed">
          {symptoms.map((f) => (
            <div className="finding symptom" key={f.id}>
              <h3>{f.title}</h3>
              <p className="small">{f.why}</p>
              {f.evidence.length > 0 && <ul className="small">{f.evidence.map((e, i) => <li key={i}>{e}</li>)}</ul>}
            </div>
          ))}
          {strengths.map((f) => (
            <div className="finding strength" key={f.id}>
              <h3>✓ {f.title}</h3>
              <p className="small">{f.why}</p>
            </div>
          ))}
        </Card>
      )}

      <Card title="Measurements per rep">
        <p className="small muted">
          View: {metrics.view} · {metrics.reps.length} reps · tracking {Math.round(metrics.trackingQuality * 100)}%
          {metrics.velocityLoss != null && ` · velocity loss ${Math.round(metrics.velocityLoss * 100)}%`}
          {metrics.estimatedRpe != null && ` · estimated RPE ${metrics.estimatedRpe.toFixed(1)}`}
        </p>
        <div className="tablewrap">
          <table>
            <thead><tr><th>Rep</th><th>Up (s)</th><th>Mean speed</th><th>Sticking point</th><th>Torso gain°</th><th>Hip/shoulder rise</th><th>Bar drift</th>{metrics.lift === "squat" && <th>Depth</th>}</tr></thead>
            <tbody>
              {metrics.reps.map((r) => (
                <tr key={r.index}>
                  <td>{r.index + 1}</td>
                  <td>{r.concentricSec.toFixed(2)}</td>
                  <td>{r.meanVelocity.toFixed(2)}</td>
                  <td>{r.stickingPoint != null ? `${Math.round(r.stickingPoint * 100)}%` : "–"}</td>
                  <td>{r.torsoAngleGainEarly != null ? r.torsoAngleGainEarly.toFixed(0) : "–"}</td>
                  <td>{r.hipShoulderRiseRatio != null ? `${r.hipShoulderRiseRatio.toFixed(2)}×` : "–"}</td>
                  <td>{r.barDriftMax != null ? r.barDriftMax.toFixed(3) : "–"}</td>
                  {metrics.lift === "squat" && <td>{r.depth != null ? (r.depth > 0 ? "below ✓" : "above") : "–"}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="small muted">Speeds are in body-heights per second; drift is a fraction of body height. 2-D video can't see inside your trunk, so bracing findings are inferred from movement patterns, with the confidence shown.</p>
      </Card>
    </>
  );
}

function Narrative({ text }: { text: string }) {
  return (
    <Card title="AI coaching note">
      {/* Plain text paragraphs; model output is never rendered as HTML. */}
      {text.split(/\n{2,}/).map((p, i) => <p key={i} style={{ whiteSpace: "pre-wrap" }}>{p}</p>)}
      <p className="small muted">Written by Claude from your measurements. It can be wrong; trust what you feel and a qualified coach.</p>
    </Card>
  );
}
