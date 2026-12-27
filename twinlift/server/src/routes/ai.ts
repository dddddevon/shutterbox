/** /api/ai : optional Claude-powered helpers. */
import { Router } from "express";
import { z } from "zod";
import { db } from "../lib/db.js";
import { HttpError, parse, zId } from "../lib/http.js";
import { assertRate } from "../lib/ratelimit.js";
import { profileOf } from "../lib/users.js";
import { aiEnabled, estimateFood } from "../ai/claude.js";

export const aiRouter = Router();

aiRouter.get("/status", (req, res) => {
  res.json({ enabled: aiEnabled(), consent: profileOf(req.user!).aiConsent });
});

aiRouter.post("/food-estimate", async (req, res) => {
  const { mediaId } = parse(z.strictObject({ mediaId: zId }), req.body);
  const user = req.user!;
  if (!aiEnabled()) throw new HttpError(503, "ai_not_configured");
  if (!profileOf(user).aiConsent) throw new HttpError(403, "ai_consent_required");
  assertRate(`ai:${user.id}`, 10, 60_000);
  const m = db.prepare("SELECT mime FROM media WHERE id = ? AND owner_id = ? AND kind = 'image'").get(mediaId, user.id) as { mime: string } | undefined;
  if (!m) throw new HttpError(400, "invalid_media");
  res.json(await estimateFood(user.id, mediaId, m.mime));
});
