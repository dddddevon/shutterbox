/** User records: loading, profile (split into public and encrypted parts), and the Me DTO. */
import type { Me, Profile, ProviderId, PublicUser } from "../../../shared/types.js";
import { db, nowIso } from "./db.js";
import { decryptJson, encryptJson, randomId } from "./crypto.js";

export interface UserRow {
  id: string;
  email: string | null;
  email_lower: string | null;
  password_hash: string | null;
  handle: string;
  profile_json: string;
  sensitive_enc: string | null;
  totp_secret_enc: string | null;
  totp_pending_enc: string | null;
  totp_last_counter: number | null;
  recovery_json: string;
  data_version: number;
  failed_logins: number;
  locked_until: number;
  created_at: string;
}

type PublicPart = Pick<Profile, "displayName" | "bio" | "units" | "defaultVisibility" | "profilePublic" | "aiConsent" | "avatarId" | "bodyPhotoId">;
type SensitivePart = Pick<Profile, "sex" | "birthYear" | "heightCm" | "bodyweightKg" | "trainingAgeYears" | "conditions" | "anthropometry">;

const PUBLIC_KEYS = ["displayName", "bio", "units", "defaultVisibility", "profilePublic", "aiConsent", "avatarId", "bodyPhotoId"] as const;
const SENSITIVE_KEYS = ["sex", "birthYear", "heightCm", "bodyweightKg", "trainingAgeYears", "conditions", "anthropometry"] as const;

const sensitiveCtx = (userId: string) => `users.sensitive:${userId}`;

const getById = db.prepare("SELECT * FROM users WHERE id = ?");
export function findUser(id: string): UserRow | undefined {
  return getById.get(id) as UserRow | undefined;
}

export function profileOf(u: UserRow): Profile {
  const pub = JSON.parse(u.profile_json) as PublicPart;
  const sens: Partial<SensitivePart> = u.sensitive_enc ? decryptJson<SensitivePart>(u.sensitive_enc, sensitiveCtx(u.id)) : {};
  return {
    displayName: pub.displayName,
    handle: u.handle,
    bio: pub.bio ?? null,
    sex: sens.sex ?? null,
    birthYear: sens.birthYear ?? null,
    heightCm: sens.heightCm ?? null,
    bodyweightKg: sens.bodyweightKg ?? null,
    trainingAgeYears: sens.trainingAgeYears ?? null,
    conditions: sens.conditions ?? null,
    units: pub.units ?? "kg",
    defaultVisibility: pub.defaultVisibility ?? "private",
    profilePublic: pub.profilePublic ?? false,
    aiConsent: pub.aiConsent ?? false,
    avatarId: pub.avatarId ?? null,
    bodyPhotoId: pub.bodyPhotoId ?? null,
    anthropometry: sens.anthropometry ?? null,
  };
}

export function saveProfile(userId: string, p: Profile) {
  const pub: Record<string, unknown> = {};
  for (const k of PUBLIC_KEYS) pub[k] = p[k];
  const sens: Record<string, unknown> = {};
  for (const k of SENSITIVE_KEYS) sens[k] = p[k];
  db.prepare("UPDATE users SET handle = ?, profile_json = ?, sensitive_enc = ? WHERE id = ?")
    .run(p.handle, JSON.stringify(pub), encryptJson(sens, sensitiveCtx(userId)), userId);
}

export function publicUser(u: Pick<UserRow, "id" | "handle" | "profile_json">): PublicUser {
  const pub = JSON.parse(u.profile_json) as PublicPart;
  return { id: u.id, handle: u.handle, displayName: pub.displayName, avatarId: pub.avatarId ?? null };
}

export function isProfilePublic(u: Pick<UserRow, "profile_json">): boolean {
  return !!(JSON.parse(u.profile_json) as PublicPart).profilePublic;
}

/** Pick a free handle based on a name or email: "alex_lifts" -> "alex_lifts", "alex_lifts_4821". */
export function freeHandle(seed: string): string {
  const base = (seed.toLowerCase().replace(/@.*/, "").replace(/[^a-z0-9_]/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "") || "lifter").slice(0, 14).padEnd(3, "0");
  const taken = db.prepare("SELECT 1 FROM users WHERE handle = ?");
  if (!taken.get(base)) return base;
  for (let i = 0; i < 50; i++) {
    const h = `${base}_${Math.floor(1000 + Math.random() * 9000)}`;
    if (!taken.get(h)) return h;
  }
  return `lifter_${randomId(6).toLowerCase().replace(/[^a-z0-9]/g, "")}`;
}

export function createUser(opts: { email: string | null; displayName: string; passwordHash?: string | null }): UserRow {
  const id = randomId();
  const handle = freeHandle(opts.displayName || opts.email || "lifter");
  const pub: PublicPart = {
    displayName: opts.displayName.slice(0, 60) || handle, bio: null, units: "kg", defaultVisibility: "private",
    profilePublic: false, aiConsent: false, avatarId: null, bodyPhotoId: null,
  };
  db.prepare(`INSERT INTO users (id, email, email_lower, password_hash, handle, profile_json, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(id, opts.email, opts.passwordHash ? opts.email!.toLowerCase() : null, opts.passwordHash ?? null, handle, JSON.stringify(pub), nowIso());
  return findUser(id)!;
}

export function bumpDataVersion(userId: string) {
  db.prepare("UPDATE users SET data_version = data_version + 1 WHERE id = ?").run(userId);
}

export function meOf(u: UserRow): Me {
  const identities = (db.prepare("SELECT provider, email FROM identities WHERE user_id = ?").all(u.id) as { provider: ProviderId; email: string | null }[])
    .map((r) => ({ provider: r.provider, email: r.email }));
  if (u.password_hash) identities.unshift({ provider: "password" as never, email: u.email });
  const recovery = JSON.parse(u.recovery_json) as string[];
  return {
    id: u.id,
    email: u.email,
    profile: profileOf(u),
    mfa: { totp: !!u.totp_secret_enc, recoveryCodesLeft: recovery.length },
    identities: identities as Me["identities"],
    mustEnrollMfa: !!u.password_hash && !u.totp_secret_enc,
    createdAt: u.created_at,
  };
}
