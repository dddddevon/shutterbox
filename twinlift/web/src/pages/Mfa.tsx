/** Second step of sign-in: the 6-digit code from an authenticator app, or a recovery code. */
import { useState } from "react";
import type { SessionState } from "../../../shared/types";
import { api, errorMessage, post } from "../lib/api";
import { useAuth } from "../lib/auth";
import { ErrorBox, TextInput } from "../components/ui";

export function MfaChallenge() {
  const { setSession } = useAuth();
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="auth-wrap">
      <div className="card">
        <h1>Two-step verification</h1>
        <p className="muted">{recovery ? "Enter one of your saved recovery codes. Each works once." : "Open your authenticator app and enter the 6-digit code for TwinLift."}</p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setErr(null);
            try {
              setSession(await api<SessionState>("/auth/mfa/verify", { method: "POST", body: { code: code.trim() }, allow401: true }));
            } catch (ex) {
              setErr(errorMessage(ex));
            }
          }}
        >
          <TextInput
            label={recovery ? "Recovery code" : "6-digit code"}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoComplete="one-time-code"
            inputMode={recovery ? "text" : "numeric"}
            pattern={recovery ? undefined : "[0-9 ]{6,7}"}
            autoFocus
            required
          />
          <ErrorBox error={err} />
          <button className="btn primary block" type="submit">Verify</button>
        </form>
        <div className="row between" style={{ marginTop: "1rem" }}>
          <button className="btn ghost small" onClick={() => { setRecovery(!recovery); setCode(""); }}>
            {recovery ? "Use authenticator code" : "Use a recovery code"}
          </button>
          <button className="btn ghost small" onClick={async () => { await post("/auth/logout").catch(() => {}); setSession({ state: "anonymous" }); }}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
