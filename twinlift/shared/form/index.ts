/**
 * Form-check findings engine (pure TypeScript, no DOM, deterministic).
 * Runs in the browser for instant feedback AND on the server, which re-runs it on
 * submitted metrics (it never trusts a report sent by a client).
 *
 * Pipeline:  metrics --(SYMPTOMS table)--> symptoms with strength 0..1
 *                    --(ROOT_CAUSES table, noisy-OR)--> ranked root causes
 *                    --(ACCESSORIES tables)--> accessory plan + summary
 * See rules.ts for the reasoning in plain language.
 */
import type {
  AccessoryRec, Anthropometry, CameraView, FormFinding, FormMetrics, FormReport, MainLift, RepMetrics,
} from "../types";
import { ROOT_CAUSES, STRENGTHS, SYMPTOMS, type AnthroFlag, type SymptomRule } from "./rules";
import { ACCESSORIES_BY_CAUSE, ACCESSORIES_BY_STICKING } from "./accessories";

export { SYMPTOMS, ROOT_CAUSES, STRENGTHS } from "./rules";
export { ACCESSORIES_BY_CAUSE, ACCESSORIES_BY_STICKING } from "./accessories";

/** Minimum confidence for a root cause to be reported. */
export const MIN_CAUSE_CONFIDENCE = 0.15;

export interface DetectedSymptom {
  rule: SymptomRule;
  /** Worst value seen (or mean for "in" rules). */
  value: number;
  /** 1-based rep numbers where it showed up (empty for set-level metrics). */
  reps: number[];
  /** 0..1 */
  strength: number;
  /** Anthropometry note if the threshold was moved. */
  anthroNote: string | null;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round2 = (v: number) => Math.round(v * 100) / 100;

/** Turn body-proportion ratios into flags the rules understand. */
export function anthroFlags(a?: Anthropometry | null): Set<AnthroFlag> {
  const flags = new Set<AnthroFlag>();
  if (!a) return flags;
  // Typical adult torso:femur (shoulder-hip : hip-knee) is about 1.15-1.3.
  if (a.torsoToFemur !== null && a.torsoToFemur < 1.05) flags.add("longFemurs");
  if (a.torsoToFemur !== null && a.torsoToFemur > 1.4) flags.add("longTorso");
  // Typical arm (shoulder-wrist) : torso is about 1.0-1.15.
  if (a.armToTorso !== null && a.armToTorso > 1.2) flags.add("longArms");
  if (a.armToTorso !== null && a.armToTorso < 0.95) flags.add("shortArms");
  return flags;
}

/** How much the tracking quality and camera view let us trust the numbers (0..1). */
export function qualityFactor(m: FormMetrics): number {
  const t = clamp(m.trackingQuality, 0, 1);
  let q = t >= 0.8 ? 1 : t >= 0.5 ? 0.5 + ((t - 0.5) / 0.3) * 0.5 : t;
  if (m.view === "unknown") q *= 0.8;
  if (m.reps.length === 0) q *= 0.5;
  return clamp(q, 0, 1);
}

function strengthFor(rule: SymptomRule, threshold: number, v: number): number {
  if (rule.op === "in") return 1;
  const span = Math.abs(rule.saturate - rule.threshold) || 1;
  const past = rule.op === ">" ? v - threshold : threshold - v;
  // Anything past the threshold counts at least 0.35, growing to 1 at saturation.
  return clamp(0.35 + 0.65 * (past / span), 0.35, 1);
}

function triggers(rule: SymptomRule, threshold: number, v: number): boolean {
  if (rule.op === ">") return v > threshold;
  if (rule.op === "<") return v < threshold;
  return v >= rule.threshold && (rule.saturate >= 1 ? v <= rule.saturate : v < rule.saturate);
}

/** Step 1: find symptoms. Rules whose camera view doesn't match are skipped entirely. */
export function detectSymptoms(m: FormMetrics, a?: Anthropometry | null): DetectedSymptom[] {
  const flags = anthroFlags(a);
  const out: DetectedSymptom[] = [];
  for (const rule of SYMPTOMS) {
    if (rule.lift !== m.lift) continue;
    if (!rule.views.includes(m.view)) continue;

    let threshold = rule.threshold;
    let anthroNote: string | null = null;
    if (rule.anthro && flags.has(rule.anthro.flag)) {
      threshold += rule.op === "<" ? -rule.anthro.shift : rule.anthro.shift;
      anthroNote = rule.anthro.note;
    }

    if (rule.metric === "velocityLoss") {
      const v = m.velocityLoss;
      if (v === null || !Number.isFinite(v) || m.reps.length < 2) continue;
      if (!triggers(rule, threshold, v)) continue;
      out.push({ rule, value: v, reps: [], strength: strengthFor(rule, threshold, v), anthroNote });
      continue;
    }

    const key = rule.metric as keyof RepMetrics;
    const measured = m.reps
      .map((r) => ({ rep: r.index, v: r[key] }))
      .filter((x): x is { rep: number; v: number } => typeof x.v === "number" && Number.isFinite(x.v));
    if (measured.length === 0) continue;
    const hits = measured.filter((x) => triggers(rule, threshold, x.v));
    if (hits.length === 0) continue;

    const fraction = hits.length / measured.length;
    // "in" rules (sticking regions) need the pattern on at least a third of the reps.
    if (rule.op === "in" && fraction < 0.34) continue;

    let value: number;
    if (rule.op === "in") value = hits.reduce((s, x) => s + x.v, 0) / hits.length;
    else if (rule.op === ">") value = Math.max(...hits.map((x) => x.v));
    else value = Math.min(...hits.map((x) => x.v));

    const base = strengthFor(rule, threshold, value);
    // Seen on every rep -> full weight; seen once out of five -> ~70% weight.
    const strength = clamp(base * (0.6 + 0.4 * fraction), 0, 1);
    out.push({ rule, value, reps: hits.map((x) => x.rep), strength, anthroNote });
  }
  return out;
}

interface ScoredCause {
  id: string;
  confidence: number;
  contributors: DetectedSymptom[];
}

/** Step 2: noisy-OR over the evidence for each root cause. */
export function scoreRootCauses(lift: MainLift, symptoms: DetectedSymptom[], quality: number): ScoredCause[] {
  const scored: ScoredCause[] = [];
  for (const cause of ROOT_CAUSES) {
    if (!cause.lifts.includes(lift)) continue;
    let notExplained = 1;
    const contributors: DetectedSymptom[] = [];
    for (const s of symptoms) {
      const w = cause.evidence[s.rule.id];
      if (!w) continue;
      notExplained *= 1 - w * s.strength;
      contributors.push(s);
    }
    if (contributors.length === 0) continue;
    const confidence = (1 - notExplained) * quality;
    if (confidence < MIN_CAUSE_CONFIDENCE) continue;
    contributors.sort((x, y) => (cause.evidence[y.rule.id] ?? 0) * y.strength - (cause.evidence[x.rule.id] ?? 0) * x.strength);
    scored.push({ id: cause.id, confidence, contributors });
  }
  // Ties broken by id so output is deterministic.
  return scored.sort((a, b) => b.confidence - a.confidence || a.id.localeCompare(b.id));
}

function viewNotes(lift: MainLift, view: CameraView): string[] {
  const notes: string[] = [];
  if ((lift === "squat" || lift === "deadlift") && view === "front") {
    notes.push("Filmed from the front: torso angle, bar path, depth and back rounding can't be judged. Film from the side at hip height for the full check.");
  }
  if (lift === "bench" && view === "front") {
    notes.push("Filmed from the front (or overhead): bar path toward face/feet can't be judged; a side view adds it.");
  }
  if (view === "side") {
    notes.push("Knee cave and left/right lockout timing need a front view; those checks were skipped.");
  }
  if (view === "unknown") {
    notes.push("The camera angle couldn't be identified, so view-specific checks were skipped and confidence lowered.");
  }
  return notes;
}

/** Main entry point. */
export function buildFormReport(metrics: FormMetrics, anthropometry?: Anthropometry | null): FormReport {
  const quality = qualityFactor(metrics);
  const symptoms = detectSymptoms(metrics, anthropometry);
  const causes = scoreRootCauses(metrics.lift, symptoms, quality);
  const causeById = new Map(ROOT_CAUSES.map((c) => [c.id, c]));

  const findings: FormFinding[] = [];

  // Root causes first (the user wants the deep reason, not the surface symptom).
  causes.forEach((sc, rank) => {
    const rule = causeById.get(sc.id)!;
    const evidence = sc.contributors.map((s) => s.rule.describe(s.value, s.reps));
    for (const s of sc.contributors) if (s.anthroNote && !evidence.includes(s.anthroNote)) evidence.push(s.anthroNote);
    findings.push({
      id: rule.id,
      kind: "root_cause",
      title: rank === 0 ? `Main limiter: ${rule.title}` : rule.title,
      confidence: round2(sc.confidence),
      why: rule.why,
      evidence,
      cues: rule.cues,
      explains: sc.contributors.map((s) => s.rule.id),
    });
  });

  // Then symptoms, each pointing at what explains it.
  for (const s of symptoms) {
    const explainedBy = causes.filter((c) => c.contributors.includes(s)).map((c) => causeById.get(c.id)!.title);
    const isAsym = s.rule.id.endsWith("_asym") || s.rule.id === "sq_valgus";
    let why = explainedBy.length
      ? `Measured on the video. Most likely explained by: ${explainedBy.slice(0, 2).join("; ")}.`
      : "Measured on the video. No single root cause stands out for it yet; watch whether it repeats.";
    if (isAsym) {
      why += " Side-to-side differences are usually downstream of the trunk, foot or hip control, so cueing the weaker side directly rarely fixes them.";
    }
    findings.push({
      id: s.rule.id,
      kind: "symptom",
      title: s.rule.title,
      confidence: round2(s.strength * quality),
      why,
      evidence: [s.rule.describe(s.value, s.reps), ...(s.anthroNote ? [s.anthroNote] : [])],
      cues: [],
    });
  }

  // Strengths.
  for (const st of STRENGTHS) {
    if (!st.lifts.includes(metrics.lift) || !st.views.includes(metrics.view) || metrics.reps.length === 0) continue;
    const ev = st.check(metrics.reps, metrics.velocityLoss);
    if (ev) {
      findings.push({ id: st.id, kind: "strength", title: st.title, confidence: round2(quality), why: "Keep doing this.", evidence: [ev], cues: [] });
    }
  }

  // Accessories: top two causes, then the sticking region.
  const accessories: AccessoryRec[] = [];
  const seen = new Set<string>();
  const add = (exercise: string, prescription: string, reason: string, addresses: string) => {
    if (seen.has(exercise) || accessories.length >= 5) return;
    seen.add(exercise);
    accessories.push({ exercise, prescription, reason, addresses });
  };
  for (const sc of causes.slice(0, 2)) {
    for (const a of (ACCESSORIES_BY_CAUSE[sc.id]?.[metrics.lift] ?? []).slice(0, 2)) add(a.exercise, a.prescription, a.reason, sc.id);
  }
  const stick = symptoms.find((s) => s.rule.metric === "stickingPoint");
  if (stick) {
    const region = stick.rule.id.match(/(low|chest|floor)$/) ? "low" : stick.rule.id.match(/(high|lockout)$/) ? "high" : "mid";
    const a = ACCESSORIES_BY_STICKING[metrics.lift][region];
    add(a.exercise, a.prescription, a.reason, stick.rule.id);
  }

  // Weak points from confident causes (always include the top one).
  const weak: string[] = [];
  causes.forEach((sc, i) => {
    if (i === 0 || sc.confidence >= 0.3) for (const w of causeById.get(sc.id)!.weakPoints) if (!weak.includes(w)) weak.push(w);
  });

  // Summary leads with the main root cause, then honest limits.
  const parts: string[] = [];
  const top = causes[0];
  if (metrics.reps.length === 0) {
    parts.push("No complete reps were detected, so there is nothing to analyse yet. Make sure the whole body and the bar are in frame for the full set.");
  } else if (top) {
    const rule = causeById.get(top.id)!;
    const symptomTitles = top.contributors.map((s) => s.rule.title.toLowerCase());
    parts.push(
      `Main limiter (${Math.round(top.confidence * 100)}% confidence): ${rule.title.toLowerCase()}. ` +
        `It explains ${symptomTitles.slice(0, 3).join(", ")}${symptomTitles.length > 3 ? " and more" : ""}. ` +
        `Fix this first; the other faults are likely downstream of it.`,
    );
    if (causes[1]) parts.push(`Second most likely: ${causeById.get(causes[1].id)!.title.toLowerCase()} (${Math.round(causes[1].confidence * 100)}%).`);
  } else {
    parts.push(`No clear technical limiter on these ${metrics.reps.length} rep(s). Positions held; keep building strength.`);
  }
  if (metrics.trackingQuality < 0.6) {
    parts.push(
      `Tracking quality was low (${Math.round(metrics.trackingQuality * 100)}% of frames were clear), so treat this as tentative. ` +
        "Film in good light, the whole body and bar in frame, camera still at hip height.",
    );
  }
  parts.push(...viewNotes(metrics.lift, metrics.view));
  parts.push("Bracing and muscle limits are inferred from movement patterns on 2D video; a camera can't measure them directly.");

  return { findings, accessories, summary: parts.join(" "), weakPoints: weak };
}
