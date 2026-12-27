import { describe, expect, it } from "vitest";
import type { FormMetrics, RepMetrics } from "../../../shared/types";
import { buildFormReport, detectSymptoms } from "../../../shared/form";

function rep(i: number, over: Partial<RepMetrics> = {}): RepMetrics {
  return {
    index: i, startSec: i * 3, endSec: i * 3 + 2.5, concentricSec: 1.2, eccentricSec: 1.3,
    peakVelocity: 0.4, meanVelocity: 0.25, stickingPoint: null, depth: null,
    torsoAngleBottom: null, torsoAngleGainEarly: null, hipShoulderRiseRatio: null,
    barDriftMax: null, kneeValgus: null, elbowFlare: null, lockoutAsymmetrySec: null,
    torsoShortening: null, ...over,
  };
}

function metrics(over: Partial<FormMetrics>): FormMetrics {
  return {
    lift: "squat", view: "side", fps: 30, durationSec: 15, trackingQuality: 0.95,
    reps: [], velocityLoss: 0.1, estimatedRpe: 7, ...over,
  };
}

describe("buildFormReport", () => {
  it("squat: hips shooting up + early torso gain -> bracing or quads is the top root cause", () => {
    const reps = [1, 2, 3].map((i) =>
      rep(i, { hipShoulderRiseRatio: 1.9, torsoAngleGainEarly: 15, stickingPoint: 0.35, depth: 0.03, barDriftMax: 0.03, torsoShortening: 0.02 }),
    );
    const r = buildFormReport(metrics({ reps }));
    const causes = r.findings.filter((f) => f.kind === "root_cause");
    expect(causes.length).toBeGreaterThan(0);
    expect(["bracing_loss", "quad_weakness"]).toContain(causes[0]!.id);
    expect(causes.map((c) => c.id)).toEqual(expect.arrayContaining(["bracing_loss", "quad_weakness"]));
    expect(causes[0]!.title.startsWith("Main limiter")).toBe(true);
    expect(causes[0]!.evidence.join(" ")).toMatch(/1\.9x/);
    expect(causes[0]!.explains).toEqual(expect.arrayContaining(["sq_hips_shoot", "sq_torso_collapse"]));
    expect(r.summary.startsWith("Main limiter")).toBe(true);
    expect(r.summary).toMatch(/inferred/);
    expect(r.accessories.length).toBeGreaterThan(0);
    expect(r.weakPoints.length).toBeGreaterThan(0);
    // symptoms listed and linked
    expect(r.findings.find((f) => f.id === "sq_hips_shoot")?.kind).toBe("symptom");
  });

  it("long femurs raise the torso-lean threshold so moderate lean is not flagged", () => {
    const reps = [1, 2].map((i) => rep(i, { torsoAngleGainEarly: 11 }));
    const m = metrics({ reps });
    expect(detectSymptoms(m).map((s) => s.rule.id)).toContain("sq_torso_collapse");
    const anthro = { torsoToFemur: 0.95, armToTorso: 1.05, femurToTibia: 1.1, notes: [], measuredAt: "2026-01-01T00:00:00Z" };
    expect(detectSymptoms(m, anthro).map((s) => s.rule.id)).not.toContain("sq_torso_collapse");
  });

  it("bench: sticking just off the chest -> pecs root cause and Spoto/paused work", () => {
    const reps = [1, 2, 3, 4].map((i) => rep(i, { stickingPoint: 0.12, eccentricSec: 1.0 }));
    const r = buildFormReport(metrics({ lift: "bench", view: "side", reps }));
    const top = r.findings.find((f) => f.kind === "root_cause");
    expect(top?.id).toBe("pec_off_chest");
    const ex = r.accessories.map((a) => a.exercise).join(" | ");
    expect(ex).toMatch(/pause|Spoto|Larsen/i);
  });

  it("deadlift: torso shortening at liftoff -> bracing_loss on top with paused deadlifts", () => {
    const reps = [1, 2, 3].map((i) => rep(i, { torsoShortening: 0.1, hipShoulderRiseRatio: 1.2, barDriftMax: 0.02 }));
    const r = buildFormReport(metrics({ lift: "deadlift", view: "side", reps }));
    const top = r.findings.find((f) => f.kind === "root_cause");
    expect(top?.id).toBe("bracing_loss");
    expect(top!.confidence).toBeGreaterThan(0.4);
    expect(r.accessories[0]!.addresses).toBe("bracing_loss");
    expect(r.accessories.map((a) => a.exercise).join(" ")).toMatch(/Paused deadlift/);
  });

  it("low tracking quality lowers confidence and says so", () => {
    const reps = [1, 2, 3].map((i) => rep(i, { torsoShortening: 0.1 }));
    const good = buildFormReport(metrics({ lift: "deadlift", reps, trackingQuality: 0.95 }));
    const bad = buildFormReport(metrics({ lift: "deadlift", reps, trackingQuality: 0.35 }));
    const g = good.findings.find((f) => f.id === "bracing_loss")!;
    const b = bad.findings.find((f) => f.id === "bracing_loss")!;
    expect(b.confidence).toBeLessThan(g.confidence * 0.5);
    expect(bad.summary).toMatch(/Tracking quality was low/);
  });

  it("ignores front-only metrics (valgus, asymmetry) when filmed from the side", () => {
    const reps = [1, 2, 3].map((i) => rep(i, { kneeValgus: 0.08, lockoutAsymmetrySec: 0.4 }));
    const side = buildFormReport(metrics({ view: "side", reps }));
    expect(side.findings.map((f) => f.id)).not.toContain("sq_valgus");
    expect(side.findings.map((f) => f.id)).not.toContain("sq_asym");
    expect(side.summary).toMatch(/front view/);

    const front = buildFormReport(metrics({ view: "front", reps }));
    const ids = front.findings.map((f) => f.id);
    expect(ids).toContain("sq_valgus");
    // Asymmetry is never the headline root cause.
    const top = front.findings.find((f) => f.kind === "root_cause")!;
    expect(top.id).not.toMatch(/asym/);
    expect(front.findings.find((f) => f.id === "sq_asym")!.why).toMatch(/downstream/);
  });

  it("clean set -> strengths, no root cause, deterministic", () => {
    const reps = [1, 2, 3].map((i) => rep(i, { depth: 0.04, torsoAngleGainEarly: 2, barDriftMax: 0.02, hipShoulderRiseRatio: 1.05 }));
    const m = metrics({ reps, velocityLoss: 0.08 });
    const r = buildFormReport(m);
    expect(r.findings.filter((f) => f.kind === "root_cause")).toHaveLength(0);
    expect(r.findings.filter((f) => f.kind === "strength").map((f) => f.id)).toEqual(
      expect.arrayContaining(["consistent_speed", "good_depth", "stable_torso", "tight_bar_path"]),
    );
    expect(JSON.stringify(buildFormReport(m))).toBe(JSON.stringify(r));
  });

  it("no reps -> explains there is nothing to analyse", () => {
    const r = buildFormReport(metrics({ reps: [] }));
    expect(r.summary).toMatch(/No complete reps/);
  });
});
