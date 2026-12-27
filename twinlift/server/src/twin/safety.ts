/**
 * Medical-condition safety notes. The free-text "conditions" field is scanned for keywords
 * that make heavy, breath-held (Valsalva) lifting or max attempts riskier. This never
 * diagnoses anything; it only tells the user to check with a clinician.
 */
import type { TwinAlert } from "../../../shared/types.js";

const RULES: { re: RegExp; message: string }[] = [
  { re: /hypertens|high blood pressure|\bhbp\b/i, message: "You listed high blood pressure. Heavy breath-held lifts spike blood pressure; get medical clearance before max attempts and avoid long breath holds." },
  { re: /heart|cardi|arrhythm|afib|a-fib|angina|stent|bypass/i, message: "You listed a heart condition. Please get clearance from your cardiologist before heavy or max-effort lifting." },
  { re: /aneurysm/i, message: "You listed an aneurysm. Max-effort lifting can be dangerous; follow your doctor's limits strictly." },
  { re: /glaucoma|retina|detach/i, message: "You listed an eye condition. Breath-held lifting raises eye pressure; check with your eye doctor." },
  { re: /hernia/i, message: "You listed a hernia. Heavy bracing increases abdominal pressure; ask your doctor what loads are safe." },
  { re: /pregnan/i, message: "You listed pregnancy. Follow your clinician's advice; avoid max attempts, lying flat late in pregnancy, and long breath holds." },
  { re: /diabet/i, message: "You listed diabetes. Watch for low blood sugar around training and keep fast carbs nearby." },
  { re: /epilep|seizure/i, message: "You listed epilepsy/seizures. Always train with a spotter or safeties and avoid training alone." },
  { re: /osteopor|osteopen/i, message: "You listed low bone density. Progress load gradually and ask your clinician about safe ranges." },
  { re: /disc|herniat|sciatica|spondyl/i, message: "You listed a spine condition. Get guidance from a physical therapist on which lifts and loads are appropriate." },
];

export function conditionAlerts(conditions: string | null): TwinAlert[] {
  if (!conditions) return [];
  return RULES.filter((r) => r.re.test(conditions)).map((r) => ({ level: "danger" as const, message: r.message }));
}
