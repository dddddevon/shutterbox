/**
 * "Sign in with Google / Microsoft / Apple" using OpenID Connect, Authorization Code flow.
 *
 * Protections, each against a specific attack:
 *  - state       (random, single use, stored server-side)  -> login CSRF / replay
 *  - browser binding cookie (state must come back to the browser that started it)
 *                                                          -> session swapping
 *  - PKCE code_verifier                                    -> stolen authorization codes
 *  - nonce inside the signed ID token                      -> token replay/injection
 *  - ID token signature checked against the provider's published keys (JWKS), plus
 *    issuer, audience and expiry                           -> forged tokens
 *  - accounts are matched by (provider, sub), NEVER by email -> account takeover via an
 *    unverified or recycled email address
 *  - `next` must be a same-site relative path             -> open redirect
 */
import { createRemoteJWKSet, importPKCS8, jwtVerify, SignJWT, type JWTPayload } from "jose";
import { createHash } from "node:crypto";
import { env } from "../env.js";
import { randomId, sha256 } from "../lib/crypto.js";
import { HttpError } from "../lib/http.js";
import type { ProviderId } from "../../../shared/types.js";

interface ProviderConfig {
  id: ProviderId;
  clientId: string;
  authUrl: string;
  tokenUrl: string;
  jwks: ReturnType<typeof createRemoteJWKSet>;
  /** Exact issuer, or a check function (Microsoft's issuer contains the user's tenant id). */
  issuer: string | ((iss: string, payload: JWTPayload) => boolean);
  scope: string;
  pkce: boolean;
  formPost: boolean;
  clientSecret: () => Promise<string>;
}

const providers = new Map<ProviderId, ProviderConfig>();

if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
  const secret = env.GOOGLE_CLIENT_SECRET;
  providers.set("google", {
    id: "google",
    clientId: env.GOOGLE_CLIENT_ID,
    authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    jwks: createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs")),
    issuer: (iss) => iss === "https://accounts.google.com" || iss === "accounts.google.com",
    scope: "openid email profile",
    pkce: true,
    formPost: false,
    clientSecret: async () => secret,
  });
}

if (env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET) {
  const secret = env.MICROSOFT_CLIENT_SECRET;
  providers.set("microsoft", {
    id: "microsoft",
    clientId: env.MICROSOFT_CLIENT_ID,
    authUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    tokenUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    jwks: createRemoteJWKSet(new URL("https://login.microsoftonline.com/common/discovery/v2.0/keys")),
    // Multi-tenant: the issuer must be login.microsoftonline.com/<the token's own tid>/v2.0
    issuer: (iss, p) => typeof p.tid === "string" && /^[0-9a-f-]{36}$/.test(p.tid) && iss === `https://login.microsoftonline.com/${p.tid}/v2.0`,
    scope: "openid email profile",
    pkce: true,
    formPost: false,
    clientSecret: async () => secret,
  });
}

if (env.APPLE_CLIENT_ID && env.APPLE_TEAM_ID && env.APPLE_KEY_ID && env.APPLE_PRIVATE_KEY) {
  const { APPLE_CLIENT_ID: clientId, APPLE_TEAM_ID: teamId, APPLE_KEY_ID: keyId } = env;
  const pem = env.APPLE_PRIVATE_KEY.replace(/\\n/g, "\n");
  providers.set("apple", {
    id: "apple",
    clientId,
    authUrl: "https://appleid.apple.com/auth/authorize",
    tokenUrl: "https://appleid.apple.com/auth/token",
    jwks: createRemoteJWKSet(new URL("https://appleid.apple.com/auth/keys")),
    issuer: "https://appleid.apple.com",
    scope: "name email",
    pkce: false,
    formPost: true, // Apple POSTs the result back when scopes are requested
    // Apple's client secret is a short-lived JWT signed with your private key.
    clientSecret: async () => {
      const key = await importPKCS8(pem, "ES256");
      return new SignJWT({})
        .setProtectedHeader({ alg: "ES256", kid: keyId })
        .setIssuer(teamId)
        .setSubject(clientId)
        .setAudience("https://appleid.apple.com")
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(key);
    },
  });
}

export function enabledProviders(): ProviderId[] {
  return [...providers.keys()];
}

export function getProvider(id: string): ProviderConfig {
  const p = providers.get(id as ProviderId);
  if (!p) throw new HttpError(404, "unknown_provider");
  return p;
}

export function redirectUri(p: ProviderConfig): string {
  return `${env.APP_ORIGIN}/api/auth/oidc/${p.id}/callback`;
}

/** Only allow "/something" paths on our own site. Rejects "//evil.com", "/\\evil.com", "https://...". */
export function safeNext(next: unknown): string {
  if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\") || next.length > 200) return "/";
  if (/[\r\n\t]/.test(next)) return "/";
  return next;
}

export function pkcePair() {
  const verifier = randomId(48);
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function buildAuthUrl(p: ProviderConfig, state: string, nonce: string, challenge: string, reauth: boolean): string {
  const u = new URL(p.authUrl);
  u.searchParams.set("client_id", p.clientId);
  u.searchParams.set("redirect_uri", redirectUri(p));
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", p.scope);
  u.searchParams.set("state", state);
  u.searchParams.set("nonce", nonce);
  if (p.pkce) {
    u.searchParams.set("code_challenge", challenge);
    u.searchParams.set("code_challenge_method", "S256");
  }
  if (p.formPost) u.searchParams.set("response_mode", "form_post");
  if (p.id === "google") u.searchParams.set("prompt", "select_account");
  if (reauth) u.searchParams.set("max_age", "0"); // force the provider to re-check the password/2FA
  return u.toString();
}

export interface VerifiedIdentity {
  subject: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
}

/** Exchange the code for tokens and verify the ID token. */
export async function exchangeCode(p: ProviderConfig, code: string, verifier: string, nonce: string): Promise<VerifiedIdentity> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri(p),
    client_id: p.clientId,
    client_secret: await p.clientSecret(),
  });
  if (p.pkce) body.set("code_verifier", verifier);
  const res = await fetch(p.tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body,
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new HttpError(401, "oidc_token_exchange_failed");
  const json = (await res.json()) as { id_token?: string };
  if (!json.id_token) throw new HttpError(401, "oidc_no_id_token");

  const { payload } = await jwtVerify(json.id_token, p.jwks, {
    audience: p.clientId,
    issuer: typeof p.issuer === "string" ? p.issuer : undefined,
    algorithms: ["RS256", "ES256"],
    clockTolerance: 60,
  });
  if (typeof p.issuer === "function" && !p.issuer(String(payload.iss), payload)) throw new HttpError(401, "oidc_bad_issuer");
  if (typeof payload.nonce !== "string" || sha256(payload.nonce) !== sha256(nonce)) throw new HttpError(401, "oidc_bad_nonce");
  if (typeof payload.sub !== "string" || !payload.sub) throw new HttpError(401, "oidc_no_subject");

  const email = typeof payload.email === "string" ? payload.email.slice(0, 254) : null;
  const ev = payload.email_verified;
  return {
    subject: payload.sub,
    email,
    emailVerified: ev === true || ev === "true",
    name: typeof payload.name === "string" ? payload.name.slice(0, 60) : null,
  };
}
