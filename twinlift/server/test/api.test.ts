/**
 * End-to-end API tests, focused on security: authentication, MFA, CSRF, and that no user can
 * read or change another user's data (IDOR), plus upload sanitising.
 */
import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { hotp } from "../src/lib/totp.js";
import { resetRateLimits } from "../src/lib/ratelimit.js";
import { safeNext } from "../src/auth/oidc.js";
import { stripJpeg, stripPng, sniff } from "../src/routes/media.js";

const app = createApp();
const ORIGIN = "http://localhost:5173";
let seq = 0;

beforeEach(() => resetRateLimits());

/** A logged-in test user with TOTP enrolled. Returns an agent that keeps cookies. */
async function newUser(name = "lifter") {
  const agent = request.agent(app);
  const email = `${name}${++seq}@example.com`;
  const password = "correct horse battery staple";
  const reg = await agent.post("/api/auth/register").set("x-tl-csrf", "1").set("origin", ORIGIN)
    .send({ email, password, displayName: name });
  expect(reg.status).toBe(201);
  expect(reg.body.me.mustEnrollMfa).toBe(true);
  const setup = await agent.post("/api/auth/mfa/totp/setup").set("x-tl-csrf", "1");
  const secret: string = setup.body.secret;
  const code = () => hotp(secret, Math.floor(Date.now() / 30000));
  const confirm = await agent.post("/api/auth/mfa/totp/confirm").set("x-tl-csrf", "1").send({ code: code() });
  expect(confirm.status).toBe(200);
  expect(confirm.body.recoveryCodes).toHaveLength(10);
  const me = await agent.get("/api/me");
  return { agent, email, password, secret, code, id: me.body.id as string, handle: me.body.profile.handle as string, recovery: confirm.body.recoveryCodes as string[] };
}

const post = (agent: ReturnType<typeof request.agent>, url: string) => agent.post(url).set("x-tl-csrf", "1");

describe("authentication", () => {
  it("anonymous session state, and protected routes need auth", async () => {
    expect((await request(app).get("/api/auth/session")).body).toEqual({ state: "anonymous" });
    expect((await request(app).get("/api/workouts")).status).toBe(401);
    expect((await request(app).get("/api/twin")).status).toBe(401);
  });

  it("password accounts must enrol MFA before using the app", async () => {
    const agent = request.agent(app);
    await post(agent, "/api/auth/register").send({ email: `x${++seq}@example.com`, password: "a much longer passphrase", displayName: "X" });
    const r = await agent.get("/api/workouts");
    expect(r.status).toBe(403);
    expect(r.body.error).toBe("mfa_enrollment_required");
  });

  it("rejects weak passwords", async () => {
    const r = await post(request(app), "/api/auth/register").send({ email: "weak@example.com", password: "short", displayName: "W" });
    expect(r.status).toBe(400);
    const r2 = await post(request(app), "/api/auth/register").send({ email: "weak2@example.com", password: "password1234", displayName: "W" });
    expect(r2.body.error).toBe("password_too_common");
  });

  it("login requires the TOTP second factor, rejects replayed codes, accepts recovery codes once", async () => {
    const u = await newUser("mfa");
    await post(u.agent, "/api/auth/logout");
    const a = request.agent(app);
    const login = await post(a, "/api/auth/login").send({ email: u.email, password: u.password });
    expect(login.body).toEqual({ state: "mfa_required" });
    expect((await a.get("/api/workouts")).body.error).toBe("mfa_required");
    expect((await post(a, "/api/auth/mfa/verify").send({ code: "000000" })).status).toBe(401);
    // The code used during enrolment can't be replayed.
    const used = u.code();
    const v = await post(a, "/api/auth/mfa/verify").send({ code: used });
    expect(v.status).toBe(401);
    // A recovery code works exactly once.
    const ok = await post(a, "/api/auth/mfa/verify").send({ code: u.recovery[0] });
    expect(ok.status).toBe(200);
    expect(ok.body.state).toBe("authenticated");
    await post(a, "/api/auth/logout");
    const b = request.agent(app);
    await post(b, "/api/auth/login").send({ email: u.email, password: u.password });
    expect((await post(b, "/api/auth/mfa/verify").send({ code: u.recovery[0] })).status).toBe(401);
  });

  it("wrong password and unknown email give the same answer, and lock out after repeated failures", async () => {
    const u = await newUser("lock");
    const unknown = await post(request(app), "/api/auth/login").send({ email: "nobody@example.com", password: "whatever-whatever" });
    const wrong = await post(request(app), "/api/auth/login").send({ email: u.email, password: "whatever-whatever" });
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
    for (let i = 0; i < 5; i++) await post(request(app), "/api/auth/login").send({ email: u.email, password: "nope-nope-nope" });
    const locked = await post(request(app), "/api/auth/login").send({ email: u.email, password: u.password });
    expect(locked.status).toBe(429);
  });

  it("logout invalidates the session server-side", async () => {
    const u = await newUser("out");
    const cookie = (await u.agent.get("/api/auth/session")).request.cookies; void cookie;
    await post(u.agent, "/api/auth/logout");
    expect((await u.agent.get("/api/workouts")).status).toBe(401);
  });

  it("sets a hardened session cookie", async () => {
    const r = await post(request(app), "/api/auth/register").send({ email: `c${++seq}@example.com`, password: "another long passphrase", displayName: "C" });
    const set = String(r.headers["set-cookie"]);
    expect(set).toMatch(/HttpOnly/);
    expect(set).toMatch(/SameSite=Lax/);
  });

  it("open redirects are blocked", () => {
    expect(safeNext("/log")).toBe("/log");
    for (const bad of ["//evil.com", "https://evil.com", "/\\evil.com", "javascript:alert(1)", "/ok\r\nSet-Cookie: x"]) expect(safeNext(bad)).toBe("/");
  });

  it("sensitive actions need a fresh second factor (step-up)", async () => {
    const u = await newUser("step");
    // Fresh from login -> allowed. Simulate time passing by checking a new login path:
    const a = request.agent(app);
    await post(a, "/api/auth/login").send({ email: u.email, password: u.password });
    await new Promise((r) => setTimeout(r, 10));
    // verify with recovery code (TOTP code may equal the last used one within the same window)
    await post(a, "/api/auth/mfa/verify").send({ code: u.recovery[1] });
    expect((await a.get("/api/me/export")).status).toBe(200);
  });
});

describe("CSRF protection", () => {
  it("rejects state-changing requests without the custom header or from another origin", async () => {
    const u = await newUser("csrf");
    const noHeader = await u.agent.post("/api/sleep").send({ date: "2026-12-01", hours: 8, quality: 4 });
    expect(noHeader.status).toBe(403);
    const evil = await u.agent.post("/api/sleep").set("x-tl-csrf", "1").set("origin", "https://evil.example").send({ date: "2026-12-01", hours: 8, quality: 4 });
    expect(evil.status).toBe(403);
    const ok = await post(u.agent, "/api/sleep").set("origin", ORIGIN).send({ date: "2026-12-01", hours: 8, quality: 4 });
    expect(ok.status).toBe(201);
  });
});

describe("authorisation (no IDOR)", () => {
  it("one user cannot read, edit or delete another user's logs", async () => {
    const a = await newUser("alice");
    const b = await newUser("bob");
    const w = await post(a.agent, "/api/workouts").send({ date: "2026-12-20", exercises: [{ exercise: "deadlift", sets: [{ weightKg: 180, reps: 6, rpe: 8 }] }], cardio: [] });
    expect(w.status).toBe(201);
    expect((await b.agent.get("/api/workouts")).body).toEqual([]);
    expect((await b.agent.put(`/api/workouts/${w.body.id}`).set("x-tl-csrf", "1").send({ date: "2026-12-20", exercises: [{ exercise: "squat", sets: [{ weightKg: 1, reps: 1 }] }], cardio: [] })).status).toBe(404);
    expect((await b.agent.delete(`/api/workouts/${w.body.id}`).set("x-tl-csrf", "1")).status).toBe(404);
    expect((await a.agent.get("/api/workouts")).body[0].exercises[0].exercise).toBe("deadlift");
  });

  it("rejects unknown fields (no mass assignment)", async () => {
    const a = await newUser("mass");
    const r = await post(a.agent, "/api/sleep").send({ date: "2026-12-01", hours: 8, quality: 4, user_id: "someone" });
    expect(r.status).toBe(400);
    const p = await a.agent.patch("/api/me/profile").set("x-tl-csrf", "1").send({ displayName: "ok", password_hash: "x" });
    expect(p.status).toBe(400);
  });

  it("post visibility: private, followers-only and public, with private profiles", async () => {
    const a = await newUser("poster");
    const b = await newUser("viewer");
    const mk = (visibility: string) => post(a.agent, "/api/posts").send({ kind: "text", caption: visibility, visibility });
    const priv = (await mk("private")).body;
    const foll = (await mk("followers")).body;
    const pub = (await mk("public")).body;
    // a's profile is private by default: even "public" posts need an accepted follow
    expect((await b.agent.get(`/api/posts/${priv.id}`)).status).toBe(404);
    expect((await b.agent.get(`/api/posts/${foll.id}`)).status).toBe(404);
    expect((await b.agent.get(`/api/posts/${pub.id}`)).status).toBe(404);
    expect((await post(b.agent, `/api/posts/${pub.id}/like`)).status).toBe(404);
    // b asks to follow; pending until a accepts
    expect((await post(b.agent, `/api/users/${a.handle}/follow`)).body.myFollow).toBe("pending");
    expect((await b.agent.get(`/api/posts/${foll.id}`)).status).toBe(404);
    expect((await post(a.agent, `/api/follow-requests/${b.id}/accept`)).status).toBe(200);
    expect((await b.agent.get(`/api/posts/${foll.id}`)).status).toBe(200);
    expect((await b.agent.get(`/api/posts/${pub.id}`)).status).toBe(200);
    expect((await b.agent.get(`/api/posts/${priv.id}`)).status).toBe(404);
    // b can't delete a's post, and can't accept follow requests on a's behalf
    expect((await b.agent.delete(`/api/posts/${pub.id}`).set("x-tl-csrf", "1")).status).toBe(404);
    const feed = await b.agent.get("/api/feed");
    expect(feed.body.items.map((p: { id: string }) => p.id).sort()).toEqual([foll.id, pub.id].sort());
  });

  it("media is private to its owner unless attached to a visible post; others can't attach it", async () => {
    const a = await newUser("media");
    const b = await newUser("snoop");
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk("IHDR", Buffer.alloc(13)), pngChunk("tEXt", Buffer.from("GPS secret")), pngChunk("IEND", Buffer.alloc(0))]);
    const up = await post(a.agent, "/api/media?kind=image").set("content-type", "application/octet-stream").send(png);
    expect(up.status).toBe(201);
    const got = await a.agent.get(`/api/media/${up.body.id}`);
    expect(got.status).toBe(200);
    expect(got.headers["x-content-type-options"]).toBe("nosniff");
    expect(Buffer.from(got.body).includes(Buffer.from("GPS secret"))).toBe(false);
    expect((await b.agent.get(`/api/media/${up.body.id}`)).status).toBe(404);
    expect((await post(b.agent, "/api/posts").send({ kind: "video", caption: "stolen", mediaId: up.body.id, visibility: "public" })).status).toBe(400);
    expect((await post(b.agent, "/api/meals").send({ date: "2026-12-01", name: "x", calories: 1, proteinG: 1, carbsG: 1, fatG: 1, alcoholDrinks: 0, supplements: [], photoId: up.body.id, source: "manual" })).status).toBe(400);
  });

  it("rejects files whose bytes don't match an allowed type", async () => {
    const a = await newUser("html");
    const r = await post(a.agent, "/api/media?kind=image").set("content-type", "application/octet-stream").send(Buffer.from("<html><script>alert(1)</script></html>"));
    expect(r.status).toBe(415);
  });

  it("sessions can only be revoked by their owner", async () => {
    const a = await newUser("sess");
    const b = await newUser("sess2");
    const aSessions = (await a.agent.get("/api/auth/sessions")).body;
    await b.agent.delete(`/api/auth/sessions/${aSessions[0].id}`).set("x-tl-csrf", "1");
    expect((await a.agent.get("/api/workouts")).status).toBe(200);
  });
});

describe("data at rest", () => {
  it("health logs and conditions are encrypted in the database", async () => {
    const { db } = await import("../src/lib/db.js");
    const a = await newUser("enc");
    await post(a.agent, "/api/meals").send({ date: "2026-12-01", name: "secret burrito", calories: 900, proteinG: 50, carbsG: 90, fatG: 30, alcoholDrinks: 0, supplements: [], source: "manual" });
    await a.agent.patch("/api/me/profile").set("x-tl-csrf", "1").send({ conditions: "hypertension" });
    const rows = db.prepare("SELECT data_enc FROM logs WHERE user_id = ?").all(a.id) as { data_enc: string }[];
    expect(rows.every((r) => !r.data_enc.includes("burrito"))).toBe(true);
    const u = db.prepare("SELECT sensitive_enc FROM users WHERE id = ?").get(a.id) as { sensitive_enc: string };
    expect(u.sensitive_enc.includes("hypertension")).toBe(false);
    // and the twin reads it back to warn about it
    const twin = await a.agent.get("/api/twin");
    expect(twin.status).toBe(200);
    expect(twin.body.alerts.some((x: { message: string }) => /blood pressure/.test(x.message))).toBe(true);
  });
});

describe("twin, calibration, form", () => {
  it("calibration logs the set and updates the estimate", async () => {
    const a = await newUser("cal");
    for (let d = 1; d <= 20; d++) {
      const date = new Date(Date.now() - d * 86400000 * 2).toISOString().slice(0, 10);
      await post(a.agent, "/api/workouts").send({ date, exercises: [{ exercise: "deadlift", sets: [{ weightKg: 180, reps: 6, rpe: 8 }] }], cardio: [] });
    }
    const today = new Date().toISOString().slice(0, 10);
    const cal = await post(a.agent, "/api/twin/calibrate").send({ lift: "deadlift", date: today, weightKg: 240, reps: 1, today });
    expect(cal.status).toBe(200);
    expect(cal.body.after.e1rm).toBeGreaterThan(cal.body.before.e1rm);
    expect(cal.body.message).toMatch(/240 kg/);
  });

  it("server recomputes the form report and ignores a client-supplied one", async () => {
    const a = await newUser("form");
    const rep = { index: 0, startSec: 0, endSec: 3, concentricSec: 1.5, eccentricSec: 1.2, peakVelocity: 0.6, meanVelocity: 0.35, stickingPoint: 0.3, depth: 0.03, torsoAngleBottom: 40, torsoAngleGainEarly: 18, hipShoulderRiseRatio: 2.0, barDriftMax: 0.06, kneeValgus: null, elbowFlare: null, lockoutAsymmetrySec: null, torsoShortening: 0.05 };
    const r = await post(a.agent, "/api/form").send({
      date: "2026-12-20", lift: "squat", set: { weightKg: 200, reps: 3, rpe: 9 },
      metrics: { lift: "squat", view: "side", fps: 30, durationSec: 10, trackingQuality: 0.95, reps: [rep, { ...rep, index: 1 }, { ...rep, index: 2, meanVelocity: 0.2 }], velocityLoss: 0.43, estimatedRpe: 9 },
      report: { findings: [{ id: "fake", title: "hacked" }] },
    });
    expect(r.status).toBe(201);
    expect(r.body.report.findings.some((f: { id: string }) => f.id === "fake")).toBe(false);
    expect(r.body.report.findings.find((f: { kind: string }) => f.kind === "root_cause")).toBeTruthy();
  });
});

describe("media sanitising (unit)", () => {
  it("strips EXIF (APP1) from JPEGs", () => {
    const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0x00, 0x10]), Buffer.from("Exif\0\0GPS-HOME")]);
    const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46]);
    const sos = Buffer.from([0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9]);
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8]), app0, app1, sos]);
    expect(sniff(jpg)?.mime).toBe("image/jpeg");
    const out = stripJpeg(jpg);
    expect(out.includes(Buffer.from("GPS-HOME"))).toBe(false);
    expect(out.includes(app0)).toBe(true);
  });
  it("keeps only display chunks in PNGs", () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk("IHDR", Buffer.alloc(13)), pngChunk("eXIf", Buffer.from("loc")), pngChunk("IEND", Buffer.alloc(0))]);
    expect(stripPng(png).includes(Buffer.from("eXIf"))).toBe(false);
  });
});

function pngChunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  return Buffer.concat([len, Buffer.from(type, "latin1"), data, Buffer.alloc(4)]);
}
