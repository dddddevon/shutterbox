/** Security audit trail: sign-ins, MFA changes, exports, deletions. Never stores secrets or full IPs. */
import type { Request } from "express";
import { db, nowIso } from "./db.js";
import { ipPrefix } from "./http.js";

const insert = db.prepare("INSERT INTO audit_log (user_id, event, ip_prefix, at, detail) VALUES (?, ?, ?, ?, ?)");

export function audit(req: Request | null, userId: string | null, event: string, detail?: string) {
  insert.run(userId, event, ipPrefix(req?.ip), nowIso(), detail ?? null);
}
