// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { api } from "../api/client";
import { ErrorNote } from "../components/ui";
import { PulseIcon } from "../components/icons";

type PingResult = { command: string; output: string; exitCode: number };

// Network tool for checking whether a lab user or host is reachable.
// CMDI-1 lives behind this page: see backend/src/routes/tools.ts.
const SUGGESTIONS = ["ping ava", "ping eve", "ping 127.0.0.1"];

export default function Ping() {
  const [host, setHost] = useState("");
  const [history, setHistory] = useState<PingResult[]>([]);
  const run = useMutation({
    mutationFn: (h: string) => api<PingResult>("/tools/ping", { method: "POST", json: { host: h } }),
    onSuccess: (r) => setHistory((h) => [...h, r].slice(-8)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (host.trim()) run.mutate(host);
  };

  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <div>
        <h1 className="page-title">Ping</h1>
        <p className="page-sub">Check whether a Shutterbox member or a host is reachable. Type ping and a username like ava or eve, a hostname, or an IP address like 127.0.0.1.</p>
      </div>

      <form onSubmit={submit} className="card grid gap-4 p-5 sm:p-6">
        <label htmlFor="ping-host" className="label">Command</label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 font-mono text-sm font-semibold text-brand-500">$</span>
            <input
              id="ping-host"
              className="input pl-9 font-mono"
              placeholder="ping ava"
              value={host}
              onChange={(e) => setHost(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              maxLength={200}
            />
          </div>
          <button className="btn-primary" disabled={!host.trim() || run.isPending}>
            <PulseIcon size={18} />
            {run.isPending ? "Pinging…" : "Ping"}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm text-neutral-500">
          Try:
          {SUGGESTIONS.map((s) => (
            <button key={s} type="button" className="rounded-full bg-brand-50 px-3 py-1 font-mono text-xs font-semibold text-brand-700 hover:bg-brand-100" onClick={() => setHost(s)}>
              {s}
            </button>
          ))}
        </div>
        <ErrorNote error={run.error} />
      </form>

      <section className="overflow-hidden rounded-3xl bg-[#1f1b33] shadow-lift ring-1 ring-black/5" aria-label="Ping output" aria-live="polite">
        <div className="flex items-center gap-2 border-b border-white/10 px-5 py-3">
          <span className="h-3 w-3 rounded-full bg-[#ff8a80]" aria-hidden />
          <span className="h-3 w-3 rounded-full bg-[#ffd27a]" aria-hidden />
          <span className="h-3 w-3 rounded-full bg-[#8ee0c0]" aria-hidden />
          <span className="ml-2 font-mono text-xs text-white/50">www-data@shutterbox-tools</span>
          {history.length > 0 && (
            <button type="button" className="ml-auto text-xs font-semibold text-white/50 hover:text-white" onClick={() => setHistory([])}>Clear</button>
          )}
        </div>
        <div className="max-h-[28rem] min-h-48 overflow-y-auto p-5 font-mono text-[13px] leading-relaxed text-[#e8e4ff]">
          {history.length === 0 && <p className="text-white/40">Output appears here.</p>}
          {history.map((r, i) => (
            <div key={i} className="mb-4 last:mb-0">
              <p>
                <span className="text-[#a08aff]">$</span> <span className="text-white">{r.command}</span>
              </p>
              <pre className="whitespace-pre-wrap break-words">{r.output}</pre>
              {r.exitCode !== 0 && <p className="text-[#ff8a80]">exit code {r.exitCode}</p>}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
