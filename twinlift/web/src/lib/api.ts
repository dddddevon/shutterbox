/**
 * The one place the web app talks to the server.
 *
 * Security notes (why it looks like this):
 *  - The session lives in an HttpOnly cookie the server sets. JavaScript never sees a token,
 *    so an XSS bug cannot steal it, and we never put anything secret in localStorage.
 *  - Every request that changes data sends `X-TL-CSRF: 1`. A plain HTML form on another site
 *    cannot add custom headers, and a cross-site fetch with one triggers a CORS preflight the
 *    server refuses, so this header (plus the server's Origin check) blocks CSRF.
 */
import type { ApiError as ApiErrorBody, MediaUploadResult } from "../../../shared/types";

export class ApiError extends Error {
  constructor(public status: number, public body: ApiErrorBody) {
    super(body.error || `HTTP ${status}`);
  }
}

/** Set by StepUpProvider: shows a TOTP dialog, resolves true if the user confirmed. */
let stepUpHandler: (() => Promise<boolean>) | null = null;
export function setStepUpHandler(fn: (() => Promise<boolean>) | null) {
  stepUpHandler = fn;
}

/** Pages that must not bounce to /login on a 401 (they ARE the login flow). */
const AUTH_PAGES = ["/login", "/mfa"];

interface Opts {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  /** Raw body (uploads). */
  raw?: Blob;
  /** Don't redirect to /login on 401 (used by the session probe). */
  allow401?: boolean;
}

export async function api<T>(path: string, opts: Opts = {}, retried = false): Promise<T> {
  const method = opts.method ?? "GET";
  const headers: Record<string, string> = { Accept: "application/json" };
  if (method !== "GET") headers["X-TL-CSRF"] = "1";
  let body: BodyInit | undefined;
  if (opts.raw) {
    headers["Content-Type"] = "application/octet-stream";
    body = opts.raw;
  } else if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  }

  const res = await fetch(`/api${path}`, { method, headers, body, credentials: "same-origin" });

  if (res.ok) {
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  let errBody: ApiErrorBody;
  try {
    errBody = (await res.json()) as ApiErrorBody;
  } catch {
    errBody = { error: res.statusText || "request_failed" };
  }

  if (res.status === 401 && !opts.allow401 && !AUTH_PAGES.includes(location.pathname)) {
    location.assign("/login");
  }
  // Sensitive actions (export, delete account, disable MFA...) need a fresh TOTP code.
  if (res.status === 403 && errBody.error === "step_up_required" && stepUpHandler && !retried) {
    if (await stepUpHandler()) return api<T>(path, opts, true);
  }
  throw new ApiError(res.status, errBody);
}

export const get = <T>(p: string) => api<T>(p);
export const post = <T>(p: string, body?: unknown) => api<T>(p, { method: "POST", body: body ?? {} });
export const put = <T>(p: string, body: unknown) => api<T>(p, { method: "PUT", body });
export const patch = <T>(p: string, body: unknown) => api<T>(p, { method: "PATCH", body });
export const del = <T>(p: string, body?: unknown) => api<T>(p, { method: "DELETE", body });

export function uploadMedia(blob: Blob, kind: "image" | "video") {
  return api<MediaUploadResult>(`/media?kind=${kind}`, { method: "POST", raw: blob });
}

/** Human message for any thrown error. */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.body.issues?.length) return e.body.issues.map((i) => `${i.path}: ${i.message}`).join("; ");
    return friendly[e.body.error] ?? e.body.error;
  }
  if (e instanceof Error) return e.message;
  return String(e);
}

const friendly: Record<string, string> = {
  invalid_credentials: "Email or password is wrong.",
  rate_limited: "Too many attempts. Wait a minute and try again.",
  invalid_code: "That code didn't work. Check your authenticator app's time and try again.",
  ai_disabled: "AI features are not available.",
  ai_consent_required: "Turn on AI features in Settings first.",
  email_taken: "That email can't be used. Try signing in instead.",
  weak_password: "Choose a longer password (at least 12 characters, not a common one).",
  registration_failed: "That email can't be used. Try signing in instead.",
  password_too_common: "That password is too common. Use a longer passphrase of a few random words.",
  password_contains_email: "Don't put your email address in your password.",
  password_too_simple: "That password is too simple. Use a longer passphrase of a few random words.",
  account_temporarily_locked: "Too many wrong passwords. This account is locked for a few minutes.",
  ai_not_configured: "AI features aren't set up on this server.",
  ai_daily_limit: "You've reached today's limit for AI features.",
  mfa_enrollment_required: "Set up an authenticator app to continue.",
  mfa_required_for_password_accounts: "Accounts with a password must keep two-step verification on.",
  handle_taken: "That handle is taken.",
  unsupported_file_type: "That file type isn't supported. Use a JPEG/PNG photo or an MP4/MOV/WebM video.",
  too_large: "That file is too large.",
  storage_quota_exceeded: "You've used all your storage. Delete some videos first.",
  csrf_header_missing: "Security check failed. Reload the page and try again.",
  bad_origin: "Security check failed. Reload the page and try again.",
};
