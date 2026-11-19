import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { useAuth } from "../auth";
import { ErrorNote } from "../components/ui";

function Shell({ title, children, foot }: { title: string; children: ReactNode; foot: ReactNode }) {
  return (
    <div className="grid min-h-screen place-items-center px-4 py-10">
      <div className="w-full max-w-sm">
        <h1 className="mb-1 text-center font-display text-4xl font-bold tracking-tight">Shutterbox</h1>
        <p className="mb-8 text-center text-sm text-neutral-500">Photos from people you follow. No ads.</p>
        <div className="card grid gap-4 p-6">
          <h2 className="font-display text-lg font-semibold">{title}</h2>
          {children}
        </div>
        <p className="mt-4 text-center text-sm text-neutral-600">{foot}</p>
      </div>
    </div>
  );
}

export function Login() {
  const { refresh } = useAuth();
  const nav = useNavigate();
  const loc = useLocation() as { state?: { from?: string } };
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/auth/login", { method: "POST", json: { username, password } });
      await refresh();
      nav(loc.state?.from ?? "/", { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell title="Log in" foot={<>New here? <Link className="font-semibold text-brand-600" to="/register">Create an account</Link></>}>
      <form onSubmit={submit} className="grid gap-3">
        <div>
          <label className="label" htmlFor="login-username">Username</label>
          <input id="login-username" className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
        </div>
        <div>
          <label className="label" htmlFor="login-password">Password</label>
          <input id="login-password" type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </div>
        <ErrorNote error={error} />
        <button className="btn-primary" disabled={busy}>{busy ? "Logging in…" : "Log in"}</button>
      </form>
      <div className="rounded-lg bg-neutral-50 p-3 text-xs text-neutral-600">
        <p className="font-semibold">Lab accounts (password: password123)</p>
        <p className="mt-1">admin · mia, leo (creators) · sam, ava (users) · eve (attacker)</p>
      </div>
    </Shell>
  );
}

export function Register() {
  const { refresh } = useAuth();
  const nav = useNavigate();
  const [form, setForm] = useState({ username: "", email: "", password: "", displayName: "" });
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/auth/register", { method: "POST", json: form });
      await refresh();
      nav("/explore", { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell title="Create an account" foot={<>Have an account? <Link className="font-semibold text-brand-600" to="/login">Log in</Link></>}>
      <form onSubmit={submit} className="grid gap-3">
        <div>
          <label className="label" htmlFor="reg-username">Username</label>
          <input id="reg-username" className="input" value={form.username} onChange={set("username")} required />
        </div>
        <div>
          <label className="label" htmlFor="reg-name">Display name</label>
          <input id="reg-name" className="input" value={form.displayName} onChange={set("displayName")} />
        </div>
        <div>
          <label className="label" htmlFor="reg-email">Email</label>
          <input id="reg-email" type="email" className="input" value={form.email} onChange={set("email")} required />
        </div>
        <div>
          <label className="label" htmlFor="reg-password">Password</label>
          <input id="reg-password" type="password" className="input" value={form.password} onChange={set("password")} minLength={8} required />
        </div>
        <ErrorNote error={error} />
        <button className="btn-primary" disabled={busy}>{busy ? "Creating…" : "Create account"}</button>
      </form>
    </Shell>
  );
}
