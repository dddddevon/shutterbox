/**
 * Body & profile: the inputs that personalise the twin (body weight, age, sex, height,
 * conditions) plus the body photo that measures your proportions (your "digital twin" shape).
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import type { Me, ProfileUpdate, Sex } from "../../../shared/types";
import { errorMessage, patch, uploadMedia } from "../lib/api";
import { useAuth, useMe } from "../lib/auth";
import { reencodeImage } from "../lib/image";
import { fmtW, fromDisplay, inputValue } from "../lib/units";
import { Card, ErrorBox, Notice, NumberInput, Select, Spinner, TextArea, TextInput } from "../components/ui";

export function Profile() {
  const me = useMe();
  const { setSession } = useAuth();
  const p = me.profile;
  const u = p.units;
  const [f, setF] = useState({
    displayName: p.displayName,
    handle: p.handle,
    bio: p.bio ?? "",
    sex: p.sex,
    birthYear: p.birthYear,
    heightCm: p.heightCm,
    bodyweight: p.bodyweightKg != null ? Number(inputValue(p.bodyweightKg, u)) : null,
    trainingAgeYears: p.trainingAgeYears,
    conditions: p.conditions ?? "",
    units: p.units,
  });
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);

  const saveUpdate = async (upd: ProfileUpdate) => {
    const next = await patch<Me>("/me/profile", upd);
    setSession({ state: "authenticated", me: next });
    return next;
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setOk(false);
    try {
      await saveUpdate({
        displayName: f.displayName.trim(),
        handle: f.handle.trim().toLowerCase(),
        bio: f.bio.trim() || null,
        sex: f.sex,
        birthYear: f.birthYear,
        heightCm: f.heightCm,
        // Body weight is entered in the CURRENT form units, which may have just been switched.
        bodyweightKg: f.bodyweight != null ? fromDisplay(f.bodyweight, f.units) : null,
        trainingAgeYears: f.trainingAgeYears,
        conditions: f.conditions.trim() || null,
        units: f.units,
      });
      setOk(true);
    } catch (ex) {
      setErr(errorMessage(ex));
    }
  };

  const onBodyPhoto = async (file: File) => {
    setErr(null);
    setPhotoBusy(true);
    try {
      // Measure proportions locally first (the photo itself is analysed on-device)...
      // Loaded on demand: the pose model code is large and only needed here and in Form check.
      const { analyzeBodyPhoto } = await import("../pose");
      const anthropometry = await analyzeBodyPhoto(file);
      // ...then store a metadata-free copy so you can see it later. Only you can view it.
      const media = await uploadMedia(await reencodeImage(file), "image");
      await saveUpdate({ anthropometry, bodyPhotoId: media.id });
    } catch (ex) {
      setErr(errorMessage(ex));
    } finally {
      setPhotoBusy(false);
    }
  };

  const onAvatar = async (file: File) => {
    setErr(null);
    try {
      const media = await uploadMedia(await reencodeImage(file, 512), "image");
      await saveUpdate({ avatarId: media.id });
    } catch (ex) {
      setErr(errorMessage(ex));
    }
  };

  const a = p.anthropometry;
  return (
    <div>
      <h1>Body &amp; profile</h1>
      <form onSubmit={save}>
        <Card title="About you">
          <div className="grid2">
            <TextInput label="Name" value={f.displayName} maxLength={60} onChange={(e) => setF({ ...f, displayName: e.target.value })} required />
            <TextInput label="Handle" value={f.handle} pattern="[a-z0-9_]{3,20}" maxLength={20} onChange={(e) => setF({ ...f, handle: e.target.value.toLowerCase() })} hint="3–20 letters, numbers or _" required />
            <Select label="Units" value={f.units} onChange={(e) => {
              const next = e.target.value as "kg" | "lb";
              // convert the typed body weight so the number keeps meaning the same mass
              setF({ ...f, units: next, bodyweight: f.bodyweight != null ? Number(inputValue(fromDisplay(f.bodyweight, f.units), next)) : null });
            }}>
              <option value="kg">Kilograms</option>
              <option value="lb">Pounds</option>
            </Select>
          </div>
          <TextArea label="Bio (public on your profile)" value={f.bio} maxLength={300} onChange={(e) => setF({ ...f, bio: e.target.value })} />
          <div className="field">
            <label htmlFor="avatar">Profile picture</label>
            <div className="row">
              {p.avatarId ? <img className="avatar lg" src={`/api/media/${p.avatarId}`} alt="" /> : <span className="avatar lg" aria-hidden="true">{p.displayName[0]?.toUpperCase()}</span>}
              <input id="avatar" type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && onAvatar(e.target.files[0])} />
            </div>
          </div>
        </Card>

        <Card title="Body">
          <div className="grid2">
            <NumberInput label={`Body weight (${f.units})`} min={20} max={700} step="0.1" value={f.bodyweight} onChange={(v) => setF({ ...f, bodyweight: v })} />
            <NumberInput label="Height (cm)" min={100} max={250} value={f.heightCm} onChange={(v) => setF({ ...f, heightCm: v })} />
            <NumberInput label="Birth year" min={1920} max={new Date().getFullYear() - 13} value={f.birthYear} onChange={(v) => setF({ ...f, birthYear: v })} />
            <Select label="Sex" value={f.sex ?? ""} onChange={(e) => setF({ ...f, sex: (e.target.value || null) as Sex | null })} hint="Used for energy needs and recovery defaults.">
              <option value="">Not set</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
              <option value="intersex">Intersex</option>
              <option value="prefer_not">Prefer not to say</option>
            </Select>
            <NumberInput label="Years of training" min={0} max={70} step="0.5" value={f.trainingAgeYears} onChange={(v) => setF({ ...f, trainingAgeYears: v })} />
          </div>
          <TextArea
            label="Health conditions, medications, anything relevant"
            value={f.conditions}
            maxLength={2000}
            onChange={(e) => setF({ ...f, conditions: e.target.value })}
            hint="Encrypted on our server and never shown to anyone else. Used only to add safety notes (for example, high blood pressure and max attempts)."
          />
        </Card>
        <ErrorBox error={err} />
        {ok && <Notice level="good">Saved.</Notice>}
        <button className="btn primary" type="submit">Save profile</button>
      </form>

      <Card title="Body proportions (digital twin shape)">
        <p className="muted small">Take a full-body photo, standing straight, facing the camera, arms slightly away from your sides, in fitted clothes. Your limb proportions change how each lift should look (for example, long thighs mean more forward lean in the squat), so the form checker uses them.</p>
        <div className="field">
          <label htmlFor="bodyphoto">Body photo</label>
          <input id="bodyphoto" type="file" accept="image/*" capture="user" disabled={photoBusy} onChange={(e) => e.target.files?.[0] && onBodyPhoto(e.target.files[0])} />
        </div>
        {photoBusy && <Spinner label="Measuring proportions on your device…" />}
        {a ? (
          <div className="stack">
            <div className="grid2">
              <div className="stat"><div className="k">Torso : thigh</div><div className="v">{a.torsoToFemur?.toFixed(2) ?? "–"}</div></div>
              <div className="stat"><div className="k">Arm : torso</div><div className="v">{a.armToTorso?.toFixed(2) ?? "–"}</div></div>
              <div className="stat"><div className="k">Thigh : shin</div><div className="v">{a.femurToTibia?.toFixed(2) ?? "–"}</div></div>
            </div>
            <ul>{a.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
            <p className="small muted">Measured {new Date(a.measuredAt).toLocaleDateString()}.</p>
          </div>
        ) : <p className="muted">No body photo analysed yet.</p>}
        {p.bodyPhotoId && <details><summary className="small">Show my body photo (private)</summary><img src={`/api/media/${p.bodyPhotoId}`} alt="Your body photo" style={{ maxHeight: 400 }} /></details>}
      </Card>
      <p className="small muted">Current body weight: {fmtW(p.bodyweightKg, u)}. Track it over time in <Link to="/log">Log → Body weight</Link>.</p>
    </div>
  );
}
