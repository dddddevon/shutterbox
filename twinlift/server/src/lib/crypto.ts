/**
 * Small, careful wrappers around node:crypto. Nothing here is home-made cryptography:
 * AES-256-GCM for encryption, scrypt for passwords, SHA-256 for token lookup, and
 * timingSafeEqual for comparisons.
 */
import {
  createCipheriv, createDecipheriv, createHash, randomBytes, scrypt as scryptCb, timingSafeEqual,
  type ScryptOptions,
} from "node:crypto";
import { env } from "../env.js";

/** URL-safe random id/token. 16 bytes = 128 bits: unguessable. */
export function randomId(bytes = 16): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256(input: string | Buffer): string {
  return createHash("sha256").update(input).digest("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

/* ---------------- Field encryption (data at rest) ---------------- */

/**
 * Encrypts a string with AES-256-GCM. `context` is bound as additional authenticated data,
 * so a ciphertext copied into another user's row (or another column) fails to decrypt.
 * Output: "v1.<iv>.<tag>.<ciphertext>" (base64url parts). The "v1" allows key rotation later.
 */
export function encrypt(plaintext: string, context: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", env.dataKey, iv);
  cipher.setAAD(Buffer.from(context));
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}

export function decrypt(payload: string, context: string): string {
  const [v, iv, tag, ct] = payload.split(".");
  if (v !== "v1" || !iv || !tag || ct == null) throw new Error("bad ciphertext");
  const d = createDecipheriv("aes-256-gcm", env.dataKey, Buffer.from(iv, "base64url"));
  d.setAAD(Buffer.from(context));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
}

export const encryptJson = (value: unknown, context: string) => encrypt(JSON.stringify(value), context);
export const decryptJson = <T>(payload: string, context: string): T => JSON.parse(decrypt(payload, context)) as T;

/* ---------------- Passwords ---------------- */

function scrypt(password: string, salt: Buffer, keylen: number, opts: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCb(password, salt, keylen, opts, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

/** scrypt with OWASP-recommended cost (N=2^17, r=8, p=1). Format: scrypt$N$r$p$salt$hash */
export async function hashPassword(password: string): Promise<string> {
  const N = env.SCRYPT_N;
  const salt = randomBytes(16);
  const key = await scrypt(password.normalize("NFKC"), salt, 32, { N, r: 8, p: 1, maxmem: 256 * 1024 * 1024 });
  return `scrypt$${N}$8$1$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, salt, hash] = stored.split("$");
  if (alg !== "scrypt" || !salt || !hash) return false;
  const key = await scrypt(password.normalize("NFKC"), Buffer.from(salt, "base64url"), 32, {
    N: Number(n), r: Number(r), p: Number(p), maxmem: 256 * 1024 * 1024,
  });
  return timingSafeEqual(key, Buffer.from(hash, "base64url"));
}

/** A real hash of a random password, used to spend the same time when an account doesn't exist. */
let dummy: string | null = null;
export async function dummyVerify(password: string): Promise<void> {
  dummy ??= await hashPassword(randomId());
  await verifyPassword(password, dummy);
}
