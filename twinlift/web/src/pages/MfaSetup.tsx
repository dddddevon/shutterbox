/**
 * Authenticator (TOTP) setup. Steps: get a secret -> scan QR -> confirm with a code ->
 * save recovery codes (shown exactly once; the server only keeps hashes of them).
 */
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { useNavigate } from "react-router-dom";
import { errorMessage, post } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Card, ErrorBox, Notice, TextInput } from "../components/ui";

export function MfaSetup({ required = false }: { required?: boolean }) {
  const { refresh, me, setSession } = useAuth();
  const nav = useNavigate();
  const [secret, setSecret] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const already = me?.mfa.totp && !codes;

  const start = async () => {
    setErr(null);
    try {
      const s = await post<{ secret: string; otpauthUrl: string }>("/auth/mfa/totp/setup");
      setSecret(s);
      // QR is generated locally: the secret never goes to a third-party QR service.
      setQr(await QRCode.toDataURL(s.otpauthUrl, { margin: 1, width: 440 }));
    } catch (e) {
      setErr(errorMessage(e));
    }
  };
  useEffect(() => {
    if (!already) void start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const download = () => {
    const blob = new Blob([`TwinLift recovery codes\nEach code works once.\n\n${codes!.join("\n")}\n`], { type: "text/plain" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "twinlift-recovery-codes.txt";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className={required ? "auth-wrap" : ""} style={required ? { maxWidth: 520 } : undefined}>
      <h1>Set up two-step verification</h1>
      {required && <Notice level="info">Email-and-password accounts must use an authenticator app. It takes a minute and protects your health data.</Notice>}
      {already && <Notice level="good">Your authenticator is already on. Manage it in Settings.</Notice>}

      {!already && !codes && (
        <Card title="1. Scan this with your authenticator app">
          <p className="muted small">Google Authenticator, Microsoft Authenticator, 1Password, Authy… any TOTP app works.</p>
          {qr ? <img className="qr" src={qr} alt="QR code to add TwinLift to your authenticator app" /> : <p className="muted">Generating…</p>}
          {secret && (
            <details>
              <summary className="small">Can't scan? Enter this key instead</summary>
              <p className="mono" style={{ wordBreak: "break-all" }}>{secret.secret.replace(/(.{4})/g, "$1 ").trim()}</p>
            </details>
          )}
          <h3>2. Enter the 6-digit code it shows</h3>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setErr(null);
              try {
                const r = await post<{ recoveryCodes: string[] }>("/auth/mfa/totp/confirm", { code: code.trim() });
                setCodes(r.recoveryCodes);
              } catch (ex) {
                setErr(errorMessage(ex));
              }
            }}
          >
            <TextInput label="Code" value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" required />
            <ErrorBox error={err} />
            <button className="btn primary" type="submit" disabled={!secret}>Turn on</button>
          </form>
        </Card>
      )}

      {codes && (
        <Card title="3. Save your recovery codes">
          <Notice level="warn">These are shown only once. If you lose your phone, a recovery code is the only way back in. Store them somewhere safe (a password manager is ideal).</Notice>
          <div className="codes">{codes.map((c) => <span key={c}>{c}</span>)}</div>
          <div className="row" style={{ marginTop: "0.75rem" }}>
            <button className="btn" onClick={() => navigator.clipboard.writeText(codes.join("\n"))}>Copy</button>
            <button className="btn" onClick={download}>Download .txt</button>
            <button
              className="btn primary"
              onClick={async () => {
                const s = await refresh();
                setSession(s);
                nav(required ? "/profile" : "/settings");
              }}
            >
              I saved them
            </button>
          </div>
        </Card>
      )}
      {required && !codes && (
        <button className="btn ghost small" onClick={async () => { await post("/auth/logout").catch(() => {}); setSession({ state: "anonymous" }); }}>Sign out</button>
      )}
    </div>
  );
}
