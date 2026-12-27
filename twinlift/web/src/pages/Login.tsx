/**
 * Sign in. Social sign-in is a full-page redirect to the provider (Authorization Code + PKCE,
 * handled entirely by the server), so no provider SDK or token ever runs in this page.
 */
import { useEffect, useState } from "react";
import type { ProviderId, SessionState } from "../../../shared/types";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth";
import { ErrorBox, TextInput } from "../components/ui";

const PROVIDER_LABEL: Record<ProviderId, string> = {
  google: "Continue with Google",
  microsoft: "Continue with Microsoft",
  apple: "Continue with Apple",
};

export function Login() {
  const { setSession } = useAuth();
  const [providers, setProviders] = useState<ProviderId[]>([]);
  const [mode, setMode] = useState<"signin" | "register">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ providers: ProviderId[] }>("/auth/providers", { allow401: true }).then((r) => setProviders(r.providers), () => setProviders([]));
    // The server redirects back with ?error=... if a provider sign-in failed.
    const e = new URLSearchParams(location.search).get("error");
    if (e) setErr("Sign-in with that provider didn't complete. Please try again.");
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const s = await api<SessionState>(mode === "signin" ? "/auth/login" : "/auth/register", {
        method: "POST",
        body: mode === "signin" ? { email, password } : { email, password, displayName },
        allow401: true,
      });
      setPassword("");
      setSession(s);
    } catch (ex) {
      setErr(errorMessage(ex));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrap">
      <div className="auth-brand">
        <h1>TwinLift</h1>
        <p className="muted">A digital twin of your squat, bench and deadlift.</p>
      </div>
      <div className="card">
        {providers.map((p) => (
          // Plain link: the browser navigates to our server, which redirects to the provider.
          <a key={p} className="btn provider" href={`/api/auth/oidc/${p}/start`}>{PROVIDER_LABEL[p]}</a>
        ))}
        {providers.length > 0 && <div className="divider">or use email</div>}
        <form onSubmit={submit}>
          {mode === "register" && (
            <TextInput label="Name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" required maxLength={60} />
          )}
          <TextInput label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          <TextInput
            label="Password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
            minLength={mode === "register" ? 12 : undefined}
            required
            hint={mode === "register" ? "At least 12 characters. You'll set up an authenticator app next (required)." : undefined}
          />
          <ErrorBox error={err} />
          <button className="btn primary block" type="submit" disabled={busy}>
            {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
          </button>
        </form>
        <p className="small muted" style={{ textAlign: "center", marginTop: "1rem" }}>
          {mode === "signin" ? "New here? " : "Have an account? "}
          <button className="iconbtn" style={{ color: "var(--accent)", display: "inline" }} onClick={() => { setMode(mode === "signin" ? "register" : "signin"); setErr(null); }}>
            {mode === "signin" ? "Create an account" : "Sign in"}
          </button>
        </p>
      </div>
      <p className="small muted" style={{ textAlign: "center" }}>
        TwinLift gives training estimates, not medical advice.
      </p>
    </div>
  );
}
