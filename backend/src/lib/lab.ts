// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
// The lab switch. LAB_MODE=vuln turns the planted flaws (six IDOR, one command injection) on, LAB_MODE=secure turns them off.
// LAB_FLAWS (optional, e.g. "IDOR-1,IDOR-4") limits vuln mode to some flaws, handy for demos.

export const FLAWS = {
  "IDOR-1": "Premium content bypass: GET /api/posts/:id and its image skip the subscription check",
  "IDOR-2": "Edit someone else's profile: PATCH /api/users/:id trusts the id in the URL",
  "IDOR-3": "Delete any post: DELETE /api/posts/:id only checks that you are logged in",
  "IDOR-4": "Read other people's DMs: GET /api/conversations/:id/messages skips the participant check",
  "IDOR-5": "Other subscribers' invoices: GET /api/invoices/:id skips the owner check",
  "IDOR-6": "Promote yourself to admin: PATCH /api/admin/users/:id only checks that you are logged in",
  "CMDI-1": "Command injection: POST /api/tools/ping pastes the host into a (simulated) shell command",
} as const;

export type FlawId = keyof typeof FLAWS;

export const labMode = (process.env.LAB_MODE ?? "vuln") === "secure" ? "secure" : "vuln";

const only = (process.env.LAB_FLAWS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

/** True when the given flaw is switched on, meaning its access check must be skipped. */
export function isVulnerable(flaw: FlawId): boolean {
  if (labMode === "secure") return false;
  return only.length === 0 || only.includes(flaw);
}

export function labStatus() {
  return {
    mode: labMode,
    flaws: (Object.keys(FLAWS) as FlawId[]).map((id) => ({
      id,
      description: FLAWS[id],
      enabled: isVulnerable(id),
    })),
  };
}
