/**
 * Step-up dialog. Some actions (export data, delete account, turn off MFA) are dangerous if
 * someone grabs your unlocked phone, so the server asks for a fresh authenticator code first.
 * api.ts calls the handler registered here when it gets `step_up_required`.
 */
import { useEffect, useRef, useState } from "react";
import { post, errorMessage, setStepUpHandler, ApiError } from "../lib/api";
import { useAuth } from "../lib/auth";

export function StepUpProvider() {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const { me } = useAuth();
  // Accounts that sign in only with Google/Microsoft/Apple and have no authenticator app
  // confirm by signing in with that provider again (the server forces a fresh login).
  const hasTotp = me ? me.mfa.totp : true;
  const provider = me?.identities.find((i) => i.provider !== "password")?.provider;

  useEffect(() => {
    setStepUpHandler(
      () =>
        new Promise<boolean>((resolve) => {
          resolver.current = resolve;
          setCode("");
          setErr(null);
          setOpen(true);
        }),
    );
    return () => setStepUpHandler(null);
  }, []);

  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);

  const finish = (ok: boolean) => {
    setOpen(false);
    resolver.current?.(ok);
    resolver.current = null;
  };

  return (
    <dialog ref={dialog} className="dialog" onCancel={(e) => { e.preventDefault(); finish(false); }} aria-labelledby="stepup-title">
      <form
        method="dialog"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await post("/auth/step-up", { code: code.trim() });
            finish(true);
          } catch (ex) {
            if (ex instanceof ApiError && ex.body.error === "reauth_required" && provider) {
              location.assign(`/api/auth/oidc/${provider}/start?reauth=1&next=${encodeURIComponent(location.pathname)}`);
              return;
            }
            setErr(errorMessage(ex));
          }
        }}
      >
        <h2 id="stepup-title">Confirm it's you</h2>
        {hasTotp ? (
          <>
            <p>Enter the 6-digit code from your authenticator app (or a recovery code).</p>
            <label htmlFor="stepup-code">Code</label>
            <input id="stepup-code" autoComplete="one-time-code" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
          </>
        ) : (
          <p>
            For your safety, sign in again with {provider ? provider[0]!.toUpperCase() + provider.slice(1) : "your provider"} to continue.
            Tip: turn on an authenticator app in Settings to confirm with a code instead.
          </p>
        )}
        {err && <div className="alert danger" role="alert">{err}</div>}
        <div className="row end">
          <button type="button" className="btn ghost" onClick={() => finish(false)}>Cancel</button>
          {hasTotp ? (
            <button type="submit" className="btn primary">Confirm</button>
          ) : (
            <button type="button" className="btn primary" disabled={!provider}
              onClick={() => location.assign(`/api/auth/oidc/${provider}/start?reauth=1&next=${encodeURIComponent(location.pathname)}`)}>
              Sign in again
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}
