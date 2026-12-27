/**
 * Media uploads (photos, videos).
 *
 *  - The file type is decided from the file's first bytes ("magic numbers"), never from the
 *    name or the Content-Type the client claims. Only JPEG/PNG images and MP4/MOV/WebM videos.
 *  - Location and camera metadata are removed (EXIF in JPEG, text/EXIF chunks in PNG,
 *    GPS atoms in MP4/MOV), so a gym video can't reveal where you live.
 *  - Files are stored outside the web root under random names and only served through an
 *    access check. Responses carry nosniff + a sandbox CSP so a file can never run as a page.
 */
import { Router, raw } from "express";
import { createReadStream } from "node:fs";
import { mkdir, unlink, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { env } from "../env.js";
import { randomId } from "../lib/crypto.js";
import { db, nowIso } from "../lib/db.js";
import { HttpError, notFound, parse, zId } from "../lib/http.js";
import { assertRate } from "../lib/ratelimit.js";
import { canSeePost, type PostRow } from "./social.js";

export const mediaRouter = Router();

const MEDIA_DIR = path.join(env.DATA_DIR, "media");
const LIMITS = { image: 8 * 1024 * 1024, video: 150 * 1024 * 1024 };
const QUOTA_BYTES = 3 * 1024 * 1024 * 1024; // 3 GB per user

export function mediaPath(id: string) {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) throw notFound();
  return path.join(MEDIA_DIR, id);
}

/* ---------------- Type sniffing ---------------- */

export function sniff(buf: Buffer): { kind: "image" | "video"; mime: string } | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { kind: "image", mime: "image/jpeg" };
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { kind: "image", mime: "image/png" };
  if (buf.length >= 12 && buf.toString("latin1", 4, 8) === "ftyp") {
    const brand = buf.toString("latin1", 8, 12);
    return { kind: "video", mime: brand === "qt  " ? "video/quicktime" : "video/mp4" };
  }
  if (buf.length >= 4 && buf.readUInt32BE(0) === 0x1a45dfa3) return { kind: "video", mime: "video/webm" };
  return null;
}

/* ---------------- Metadata stripping ---------------- */

/** Rebuild a JPEG without APP1..APP15 (EXIF, XMP, ...) and COM segments. Keeps APP0 (JFIF) and image data. */
export function stripJpeg(buf: Buffer): Buffer {
  const out: Buffer[] = [buf.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) throw new HttpError(400, "corrupt_image");
    const marker = buf[i + 1]!;
    if (marker === 0xda) { out.push(buf.subarray(i)); return Buffer.concat(out); } // start of scan: rest is image data
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { out.push(buf.subarray(i, i + 2)); i += 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > buf.length) throw new HttpError(400, "corrupt_image");
    const drop = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!drop) out.push(buf.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  throw new HttpError(400, "corrupt_image");
}

/** Rebuild a PNG keeping only chunks needed to display it (drops tEXt/iTXt/zTXt/eXIf/tIME...). */
export function stripPng(buf: Buffer): Buffer {
  const keep = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "sBIT", "pHYs", "bKGD"]);
  const out: Buffer[] = [buf.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= buf.length) {
    const len = buf.readUInt32BE(i);
    const type = buf.toString("latin1", i + 4, i + 8);
    const end = i + 12 + len;
    if (end > buf.length) throw new HttpError(400, "corrupt_image");
    if (keep.has(type)) out.push(buf.subarray(i, end));
    i = end;
    if (type === "IEND") break;
  }
  return Buffer.concat(out);
}

/**
 * Zero out location atoms in MP4/MOV ("©xyz" and "loci" from iPhones and Android cameras)
 * by walking the atom tree. The container stays valid because sizes don't change.
 */
export function scrubMp4Location(buf: Buffer): Buffer {
  const containers = new Set(["moov", "udta", "trak", "meta", "mdia", "minf", "ilst"]);
  const walk = (start: number, end: number) => {
    let i = start;
    while (i + 8 <= end) {
      let size = buf.readUInt32BE(i);
      const type = buf.toString("latin1", i + 4, i + 8);
      let header = 8;
      if (size === 1 && i + 16 <= end) { size = Number(buf.readBigUInt64BE(i + 8)); header = 16; }
      else if (size === 0) size = end - i;
      if (size < header || i + size > end) return;
      if (type === "\u00a9xyz" || type === "loci") buf.fill(0, i + header, i + size);
      else if (containers.has(type)) walk(i + header + (type === "meta" ? 4 : 0), i + size);
      i += size;
    }
  };
  walk(0, buf.length);
  // QuickTime keys-based metadata ("com.apple.quicktime.location.ISO6709") keeps the value as
  // text like "+40.7128-074.0060+010.000/". The moov box sits at the start or end of the file,
  // so scan those regions and overwrite any such coordinate with zeros (same length).
  const regions: [number, number][] = [[0, Math.min(buf.length, 4 << 20)], [Math.max(0, buf.length - (4 << 20)), buf.length]];
  for (const [a, b] of regions) {
    const text = buf.toString("latin1", a, b);
    for (const m of text.matchAll(/[+-]\d{2}\.\d{2,}[+-]\d{3}\.\d{2,}(?:[+-]\d+(?:\.\d+)?)?\//g)) {
      buf.fill(0x30, a + m.index!, a + m.index! + m[0].length - 1);
    }
  }
  return buf;
}

/* ---------------- Access control ---------------- */

export function assertOwnMedia(userId: string, mediaId: string) {
  const row = db.prepare("SELECT 1 FROM media WHERE id = ? AND owner_id = ?").get(mediaId, userId);
  if (!row) throw new HttpError(400, "invalid_media");
}

/**
 * May `viewerId` see this media? The owner always can. Others can if it is a profile avatar,
 * or attached to a post they are allowed to see. Body photos and meal photos stay private.
 */
export function canSeeMedia(viewerId: string, media: { id: string; owner_id: string }): boolean {
  if (media.owner_id === viewerId) return true;
  const owner = db.prepare("SELECT profile_json FROM users WHERE id = ?").get(media.owner_id) as { profile_json: string } | undefined;
  if (owner && JSON.parse(owner.profile_json).avatarId === media.id) return true;
  const posts = db.prepare("SELECT * FROM posts WHERE media_id = ?").all(media.id) as unknown as PostRow[];
  return posts.some((p) => canSeePost(viewerId, p));
}

/* ---------------- Routes ---------------- */

mediaRouter.post(
  "/",
  raw({ type: "application/octet-stream", limit: LIMITS.video }),
  async (req, res) => {
    const { kind } = parse(z.object({ kind: z.enum(["image", "video"]) }), req.query);
    const userId = req.user!.id;
    assertRate(`upload:${userId}`, 60, 60 * 60_000);
    const body = req.body;
    if (!Buffer.isBuffer(body) || body.length === 0) throw new HttpError(400, "empty_upload");
    if (body.length > LIMITS[kind]) throw new HttpError(413, "too_large");
    const type = sniff(body);
    if (!type || type.kind !== kind) throw new HttpError(415, "unsupported_file_type");
    const used = (db.prepare("SELECT COALESCE(SUM(bytes), 0) AS b FROM media WHERE owner_id = ?").get(userId) as { b: number }).b;
    if (used + body.length > QUOTA_BYTES) throw new HttpError(413, "storage_quota_exceeded");

    let clean: Buffer;
    if (type.mime === "image/jpeg") clean = stripJpeg(body);
    else if (type.mime === "image/png") clean = stripPng(body);
    else if (type.mime === "video/webm") clean = body;
    else clean = scrubMp4Location(Buffer.from(body));

    const id = randomId();
    await mkdir(MEDIA_DIR, { recursive: true, mode: 0o700 });
    await writeFile(mediaPath(id), clean, { mode: 0o600, flag: "wx" });
    db.prepare("INSERT INTO media (id, owner_id, kind, mime, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, userId, type.kind, type.mime, clean.length, nowIso());
    res.status(201).json({ id, type: type.kind, bytes: clean.length });
  },
);

mediaRouter.get("/:id", async (req, res) => {
  const id = parse(zId, req.params.id);
  const media = db.prepare("SELECT * FROM media WHERE id = ?").get(id) as { id: string; owner_id: string; mime: string; bytes: number } | undefined;
  if (!media || !canSeeMedia(req.user!.id, media)) throw notFound();
  const file = mediaPath(media.id);
  const size = (await stat(file)).size;
  res.set({
    "Content-Type": media.mime,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cache-Control": "private, max-age=3600",
    "Content-Disposition": "inline",
    "Accept-Ranges": "bytes",
    "Cross-Origin-Resource-Policy": "same-origin",
  });
  // Range requests let phones seek in videos without downloading the whole file.
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.get("range") ?? "");
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : size - Number(range[2]);
    let end = range[1] && range[2] ? Number(range[2]) : size - 1;
    start = Math.max(0, start);
    end = Math.min(size - 1, end);
    if (start > end) { res.status(416).set("Content-Range", `bytes */${size}`).end(); return; }
    res.status(206).set({ "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) });
    createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.set("Content-Length", String(size));
  createReadStream(file).pipe(res);
});

mediaRouter.delete("/:id", async (req, res) => {
  const id = parse(zId, req.params.id);
  const r = db.prepare("DELETE FROM media WHERE id = ? AND owner_id = ?").run(id, req.user!.id);
  if (r.changes === 0) throw notFound();
  await unlink(mediaPath(id)).catch(() => {});
  res.json({ ok: true });
});

export async function deleteAllMedia(userId: string) {
  const ids = db.prepare("SELECT id FROM media WHERE owner_id = ?").all(userId) as { id: string }[];
  for (const { id } of ids) await unlink(mediaPath(id)).catch(() => {});
}
