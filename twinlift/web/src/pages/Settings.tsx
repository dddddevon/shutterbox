/** Settings: privacy, AI consent, security (MFA, sessions, password), data export, deletion. */
import { useState } from "react";
import { Link } from "react-router-dom";
import type { Me, SessionInfo, Visibility } from "../../../shared/types";
import { api, del, errorMessage, get, patch, post } from "../lib/api";
import { useAuth, useMe } from "../lib/auth";
import { timeAgo } from "../lib/format";
import { useAsync } from "../lib/useAsync";
import { AsyncButton, Card, ErrorBox, Notice, Select, Spinner, TextInput, Toggle } from "../components/ui";

export function Settings() {
  const me = useMe();
  const { setSession } = useAuth();
  const [err, setErr] = useState<string | null>(null);

  const update = async (upd: Parameters<typeof patch>[1]) => {
    setErr(null);
    try {
      setSession({ state: "authenticated", me: await patch<Me>("/me/profile", upd) });
    } catch (e) {
      setErr(errorMessage(e));
    }
  };

  return (
    <div>
      <h1>Settings</h1>
      <div className="row mobile-only" style={{ marginBottom: "0.75rem" }}>
        <Link className="btn small" to="/profile">Body &amp; profile</Link>
        <Link className="btn small" to="/simulate">What-if</Link>
        <Link className="btn small" to="/calibrate">Calibrate</Link>
      </div>
      <ErrorBox error={err} />
      <Card title="Privacy">
        <Toggle
          label="Public profile"
          checked={me.profile.profilePublic}
          onChange={(v) => update({ profilePublic: v })}
          hint="Off: people must request to follow you before they see your posts. Your logs, health data and twin are never public either way."
        />
        <Select label="Default visibility for new posts" value={me.profile.defaultVisibility} onChange={(e) => update({ defaultVisibility: e.target.value as Visibility })}>
          <option value="private">Only me</option>
          <option value="followers">Followers</option>
          <option value="public">Everyone</option>
        </Select>
      </Card>

      <Card title="AI features">
        <Toggle label="Use AI for meal photos and coaching notes" checked={me.profile.aiConsent} onChange={(v) => update({ aiConsent: v })} />
        <p className="small muted">
          When on, and only when you press an AI button, TwinLift sends to Anthropic's Claude API: the meal photo you chose (location data removed), or the
          numbers measured from a form-check video (angles, speeds, rep counts — never the video itself). Your name, email and health conditions are not sent.
          Turn this off any time.
        </p>
      </Card>

      <Security me={me} />

      <Card title="Your data">
        <p className="small muted">Download everything TwinLift stores about you as JSON. Requires a fresh authenticator code if MFA is on.</p>
        <AsyncButton
          onClick={async () => {
            setErr(null);
            try {
              const data = await get<unknown>("/me/export");
              const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
              const a = document.createElement("a");
              a.href = URL.createObjectURL(blob);
              a.download = `twinlift-export-${new Date().toISOString().slice(0, 10)}.json`;
              a.click();
              URL.revokeObjectURL(a.href);
            } catch (e) { setErr(errorMessage(e)); }
          }}
        >
          Export my data
        </AsyncButton>
      </Card>

      <DeleteAccount />

      <AsyncButton className="btn block" onClick={async () => { await post("/auth/logout").catch(() => {}); setSession({ state: "anonymous" }); }}>
        Sign out
      </AsyncButton>
    </div>
  );
}

function Security({ me }: { me: Me }) {
  const { refresh, setSession } = useAuth();
  const sessions = useAsync(() => get<SessionInfo[]>("/auth/sessions"));
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const hasPassword = me.identities.some((i) => i.provider === "password");
  const [pw, setPw] = useState({ current: "", next: "" });
  const [pwOk, setPwOk] = useState(false);

  return (
    <Card title="Security">
      <h3>Sign-in methods</h3>
      <ul className="list">
        {me.identities.map((i, k) => <li key={k}><span><strong>{i.provider === "password" ? "Email & password" : i.provider[0]!.toUpperCase() + i.provider.slice(1)}</strong> <span className="muted">{i.email}</span></span></li>)}
      </ul>

      <h3>Two-step verification (authenticator app)</h3>
      {me.mfa.totp ? (
        <>
          <Notice level="good">On · {me.mfa.recoveryCodesLeft} recovery codes left</Notice>
          <TextInput label="Current 6-digit code (to change MFA)" value={code} inputMode="numeric" autoComplete="one-time-code" onChange={(e) => setCode(e.target.value)} />
          <div className="row">
            <AsyncButton onClick={async () => {
              setErr(null);
              try { setCodes((await post<{ recoveryCodes: string[] }>("/auth/mfa/recovery/regenerate", { code: code.trim() })).recoveryCodes); setCode(""); await refresh().then(setSession); }
              catch (e) { setErr(errorMessage(e)); }
            }}>New recovery codes</AsyncButton>
            {!hasPassword && (
              <AsyncButton className="btn danger" onClick={async () => {
                if (!confirm("Turn off two-step verification? Your account will be easier to break into.")) return;
                setErr(null);
                try { await post("/auth/mfa/totp/disable", { code: code.trim() }); setCode(""); await refresh().then(setSession); }
                catch (e) { setErr(errorMessage(e)); }
              }}>Turn off</AsyncButton>
            )}
          </div>
          {hasPassword && <p className="small muted">Email-and-password accounts must keep two-step verification on.</p>}
          {codes && (
            <>
              <Notice level="warn">Save these now; they won't be shown again. Old codes no longer work.</Notice>
              <div className="codes">{codes.map((c) => <span key={c}>{c}</span>)}</div>
              <button className="btn small" onClick={() => navigator.clipboard.writeText(codes.join("\n"))}>Copy</button>
            </>
          )}
        </>
      ) : (
        <>
          <Notice level="warn">Off. Your Google/Microsoft/Apple account's own 2-step protects sign-in, but adding TwinLift's own code protects your health data even if that account is compromised.</Notice>
          <Link className="btn primary" to="/mfa/setup">Set up authenticator</Link>
        </>
      )}
      <ErrorBox error={err} />

      {hasPassword && (
        <>
          <h3>Change password</h3>
          <form onSubmit={async (e) => {
            e.preventDefault();
            setErr(null); setPwOk(false);
            try { await post("/auth/password", pw); setPw({ current: "", next: "" }); setPwOk(true); void sessions.reload(); }
            catch (ex) { setErr(errorMessage(ex)); }
          }}>
            <div className="grid2">
              <TextInput label="Current password" type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required />
              <TextInput label="New password" type="password" autoComplete="new-password" minLength={12} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required />
            </div>
            {pwOk && <Notice level="good">Password changed. Other devices were signed out.</Notice>}
            <button className="btn" type="submit">Change password</button>
          </form>
        </>
      )}

      <h3>Where you're signed in</h3>
      {sessions.loading && <Spinner />}
      <ul className="list">
        {sessions.data?.map((s) => (
          <li key={s.id}>
            <div>
              <strong>{describeUA(s.userAgent)}</strong> {s.current && <span className="pill">this device</span>}
              <div className="small muted">{s.ipPrefix ?? "unknown network"} · active {timeAgo(s.lastSeenAt)} · signed in {timeAgo(s.createdAt)}</div>
            </div>
            {!s.current && <AsyncButton className="btn small danger" onClick={async () => { await del(`/auth/sessions/${s.id}`); await sessions.reload(); }}>Sign out</AsyncButton>}
          </li>
        ))}
      </ul>
      {(sessions.data?.length ?? 0) > 1 && (
        <AsyncButton className="btn small" onClick={async () => { await post("/auth/sessions/revoke-others"); await sessions.reload(); }}>Sign out all other devices</AsyncButton>
      )}
    </Card>
  );
}

function describeUA(ua: string | null): string {
  if (!ua) return "Unknown device";
  const os = /iPhone|iPad/.test(ua) ? "iPhone/iPad" : /Android/.test(ua) ? "Android" : /Mac OS/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Device";
  const br = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return `${br} on ${os}`;
}

function DeleteAccount() {
  const { setSession } = useAuth();
  const [confirmText, setConfirmText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  return (
    <Card title="Delete account">
      <p className="small muted">Permanently deletes your account, logs, form checks, posts, comments and uploaded media. This cannot be undone. Export your data first if you want a copy.</p>
      <TextInput label='Type DELETE to confirm' value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoComplete="off" />
      <ErrorBox error={err} />
      <AsyncButton
        className="btn danger"
        disabled={confirmText !== "DELETE"}
        onClick={async () => {
          setErr(null);
          try {
            await api("/me", { method: "DELETE", body: { confirm: "DELETE" } });
            setSession({ state: "anonymous" });
          } catch (e) { setErr(errorMessage(e)); }
        }}
      >
        Delete my account forever
      </AsyncButton>
    </Card>
  );
}
