/** Share progress: a twin chart snapshot, a PR, a photo/video, or just text. */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { ChartSnapshot, MainLift, Post, PostKind, TwinResponse, Visibility } from "../../../shared/types";
import { MAIN_LIFTS } from "../../../shared/types";
import { errorMessage, get, post, uploadMedia } from "../lib/api";
import { useMe } from "../lib/auth";
import { LIFT_LABEL } from "../lib/format";
import { reencodeImage } from "../lib/image";
import { fromDisplay } from "../lib/units";
import { Card, ErrorBox, Notice, NumberInput, Select, Spinner, Tabs, TextArea } from "../components/ui";
import { Sparkline } from "../components/charts/Sparkline";

const MAX_VIDEO_MB = 150;

export function NewPost() {
  const me = useMe();
  const u = me.profile.units;
  const nav = useNavigate();
  const [kind, setKind] = useState<PostKind>("progress");
  const [caption, setCaption] = useState("");
  const [visibility, setVisibility] = useState<Visibility>(me.profile.defaultVisibility);
  const [lift, setLift] = useState<MainLift>("squat");
  const [days, setDays] = useState(90);
  const [chart, setChart] = useState<ChartSnapshot | null>(null);
  const [prW, setPrW] = useState<number | null>(null);
  const [prReps, setPrReps] = useState<number | null>(1);
  const [file, setFile] = useState<File | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const buildChart = async () => {
    setErr(null);
    try {
      const t = await get<TwinResponse>(`/twin?days=${days}&forecast=0`);
      const s = t.lifts.find((l) => l.lift === lift)?.series.filter((p) => !p.forecast) ?? [];
      if (s.length < 2) return setErr(`Not enough ${LIFT_LABEL[lift].toLowerCase()} data yet.`);
      // Keep ~40 points: enough for the shape, small enough to store with the post.
      const step = Math.max(1, Math.ceil(s.length / 40));
      const pts = s.filter((_, i) => i % step === 0 || i === s.length - 1).map((p) => ({ date: p.date, e1rm: Math.round(p.e1rm * 10) / 10 }));
      setChart({ lift, points: pts });
    } catch (e) { setErr(errorMessage(e)); }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      let mediaId: string | null = null;
      if (file && (kind === "video" || kind === "pr" || kind === "text")) {
        const isVideo = file.type.startsWith("video/");
        if (isVideo && file.size > MAX_VIDEO_MB * 1e6) throw new Error(`Video is over ${MAX_VIDEO_MB} MB. Trim it first.`);
        mediaId = (await uploadMedia(isVideo ? file : await reencodeImage(file), isVideo ? "video" : "image")).id;
      }
      if (kind === "progress" && !chart) throw new Error("Build the chart first.");
      if (kind === "pr" && (!prW || !prReps)) throw new Error("Enter the PR weight and reps.");
      const created = await post<Post>("/posts", {
        kind,
        caption: caption.trim(),
        mediaId,
        chart: kind === "progress" ? chart : null,
        pr: kind === "pr" ? { lift, weightKg: fromDisplay(prW!, u), reps: prReps! } : null,
        visibility,
      });
      nav(`/post/${created.id}`);
    } catch (ex) { setErr(errorMessage(ex)); } finally { setBusy(false); }
  };

  return (
    <div style={{ maxWidth: 640, margin: "0 auto" }}>
      <h1>Share</h1>
      <Tabs label="Post type" value={kind} onChange={(k) => { setKind(k); setFile(null); }} tabs={[
        { id: "progress", label: "Progress chart" }, { id: "pr", label: "PR" }, { id: "video", label: "Photo / video" }, { id: "text", label: "Text" },
      ]} />
      <form onSubmit={submit}>
        <Card>
          {(kind === "progress" || kind === "pr") && (
            <Select label="Lift" value={lift} onChange={(e) => { setLift(e.target.value as MainLift); setChart(null); }}>
              {MAIN_LIFTS.map((l) => <option key={l} value={l}>{LIFT_LABEL[l]}</option>)}
            </Select>
          )}
          {kind === "progress" && (
            <>
              <Select label="Period" value={days} onChange={(e) => { setDays(Number(e.target.value)); setChart(null); }}>
                <option value={30}>30 days</option><option value={90}>90 days</option><option value={180}>6 months</option><option value={365}>1 year</option>
              </Select>
              <button type="button" className="btn" onClick={buildChart}>Build chart from my twin</button>
              {chart && <div className="card" style={{ marginTop: "0.75rem", padding: "0.75rem 0 0" }}><Sparkline chart={chart} units={u} /></div>}
              <p className="hint">Only the predicted-1RM line is shared. Your logs, food, sleep and health data stay private.</p>
            </>
          )}
          {kind === "pr" && (
            <div className="grid2">
              <NumberInput label={`Weight (${u})`} min={1} step="0.5" value={prW} onChange={setPrW} required />
              <NumberInput label="Reps" min={1} max={30} value={prReps} onChange={setPrReps} required />
            </div>
          )}
          {kind !== "progress" && (
            <div className="field">
              <label htmlFor="media">{kind === "video" ? "Photo or video" : "Add a photo or video (optional)"}</label>
              <input id="media" type="file" accept="image/*,video/mp4,video/quicktime,video/webm" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required={kind === "video"} />
              <p className="hint">Photos are stripped of location data before upload. Videos up to {MAX_VIDEO_MB} MB.</p>
            </div>
          )}
          <TextArea label="Caption" value={caption} maxLength={2000} onChange={(e) => setCaption(e.target.value)} required={kind === "text"} />
          <Select label="Who can see this" value={visibility} onChange={(e) => setVisibility(e.target.value as Visibility)}>
            <option value="private">Only me</option>
            <option value="followers">Followers</option>
            <option value="public">Everyone</option>
          </Select>
          {visibility === "public" && <Notice level="info">Anyone with the link can see this post.</Notice>}
          <ErrorBox error={err} />
          {busy && <Spinner label="Uploading…" />}
          <button className="btn primary" type="submit" disabled={busy}>Post</button>
        </Card>
      </form>
    </div>
  );
}
