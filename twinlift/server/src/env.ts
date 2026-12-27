/**
 * Configuration, read once from environment variables and validated.
 * In production the server refuses to start with weak or missing security settings.
 */
import { z } from "zod";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const schema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().default(4000),
  /** The exact origin users load the app from, e.g. https://twinlift.app (no trailing slash). */
  APP_ORIGIN: z.string().url().default("http://localhost:5173"),
  DATA_DIR: z.string().default("./data"),
  /** 32 random bytes, base64. Encrypts health data, TOTP secrets and notes at rest. */
  DATA_KEY: z.string().optional(),
  /** Number of reverse proxies in front of the app (for correct client IPs). 0 = none. */
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  SCRYPT_N: z.coerce.number().int().default(1 << 17),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  MICROSOFT_CLIENT_ID: z.string().optional(),
  MICROSOFT_CLIENT_SECRET: z.string().optional(),
  APPLE_CLIENT_ID: z.string().optional(),
  APPLE_TEAM_ID: z.string().optional(),
  APPLE_KEY_ID: z.string().optional(),
  /** Contents of the .p8 key (newlines may be written as \n). */
  APPLE_PRIVATE_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  AI_MODEL: z.string().default("claude-opus-5-6"),
  /** Serve the built web app from this folder (production). */
  WEB_DIST: z.string().default("../web/dist"),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid configuration:", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  process.exit(1);
}
const raw = parsed.data;
const isProd = raw.NODE_ENV === "production";

mkdirSync(raw.DATA_DIR, { recursive: true, mode: 0o700 });

function loadDataKey(): Buffer {
  if (raw.DATA_KEY) {
    const k = Buffer.from(raw.DATA_KEY, "base64");
    if (k.length !== 32) throw new Error("DATA_KEY must be 32 bytes, base64-encoded (openssl rand -base64 32)");
    return k;
  }
  if (isProd) throw new Error("DATA_KEY is required in production");
  // Development only: keep a generated key next to the database so restarts can still decrypt.
  const file = path.join(raw.DATA_DIR, "dev-data-key");
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString("base64"), { mode: 0o600 });
  if (raw.NODE_ENV !== "test") console.warn("[twinlift] DATA_KEY not set: using a generated development key in", file);
  return Buffer.from(readFileSync(file, "utf8").trim(), "base64");
}

if (isProd && !raw.APP_ORIGIN.startsWith("https://")) {
  throw new Error("APP_ORIGIN must be https in production");
}

export const env = {
  ...raw,
  isProd,
  dataKey: loadDataKey(),
  /** Cookies are Secure whenever the app is served over https. */
  secureCookies: raw.APP_ORIGIN.startsWith("https://") || isProd,
};
export type Env = typeof env;
