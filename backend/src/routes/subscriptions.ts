// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
import { Router, type Request } from "express";
import { z } from "zod";
import { db } from "../lib/db.js";
import { HttpError, forbidden, intParam, notFound } from "../lib/http.js";
import { hasActiveSubscription } from "../lib/access.js";
import { isVulnerable } from "../lib/lab.js";
import { publicUser } from "../lib/dto.js";
import { TEST_CARDS, createCheckoutSession, sendWebhook, verifySignature, type CheckoutCompleted } from "../services/billing.js";
import { me, requireAuth } from "../middleware/auth.js";

export const subscriptions = Router();
export const invoices = Router();
export const billing = Router();

/* ---------- subscriptions ---------- */

subscriptions.get("/", requireAuth, async (req, res) => {
  const list = await db.subscription.findMany({
    where: { subscriberId: me(req).id, status: { not: "pending" } },
    include: { creator: { select: publicUser } },
    orderBy: { createdAt: "desc" },
  });
  res.json(list);
});

/** Step 1 of subscribing: create a pending subscription and a checkout session. */
subscriptions.post("/", requireAuth, async (req, res) => {
  const { creatorId } = z.object({ creatorId: z.number().int() }).parse(req.body);
  const current = me(req);
  if (creatorId === current.id) throw new HttpError(400, "You can't subscribe to yourself");
  const creator = await db.user.findUnique({ where: { id: creatorId } });
  if (!creator || !creator.subscriptionPriceCents) throw notFound("This account doesn't offer subscriptions");
  if (await hasActiveSubscription(current.id, creatorId)) throw new HttpError(409, "You're already subscribed");

  const { sessionId, checkoutUrl } = createCheckoutSession();
  await db.subscription.create({
    data: {
      subscriberId: current.id,
      creatorId,
      priceCents: creator.subscriptionPriceCents,
      providerRef: sessionId,
      status: "pending",
    },
  });
  res.status(201).json({ sessionId, checkoutUrl });
});

subscriptions.post("/:id/cancel", requireAuth, async (req, res) => {
  const sub = await db.subscription.findUnique({ where: { id: intParam(req) } });
  if (!sub) throw notFound("Subscription not found");
  if (sub.subscriberId !== me(req).id) throw forbidden("You can only cancel your own subscriptions");
  const updated = await db.subscription.update({ where: { id: sub.id }, data: { status: "canceled" } });
  res.json(updated);
});

/* ---------- invoices ---------- */

invoices.get("/", requireAuth, async (req, res) => {
  const list = await db.invoice.findMany({
    where: { subscription: { subscriberId: me(req).id } },
    include: { subscription: { include: { creator: { select: publicUser } } } },
    orderBy: { paidAt: "desc" },
  });
  res.json(list);
});

// IDOR-5: in vuln mode any logged-in user can read any invoice, including name, address and card last4.
invoices.get("/:id", requireAuth, async (req, res) => {
  const inv = await db.invoice.findUnique({
    where: { id: intParam(req) },
    include: { subscription: { include: { creator: { select: publicUser }, subscriber: { select: publicUser } } } },
  });
  if (!inv) throw notFound("Invoice not found");
  if (!isVulnerable("IDOR-5") && inv.subscription.subscriberId !== me(req).id) {
    throw forbidden("This isn't your invoice");
  }
  res.json(inv);
});

/* ---------- billing: mock provider + webhook ---------- */

async function pendingSession(sessionId: string) {
  const sub = await db.subscription.findUnique({
    where: { providerRef: sessionId },
    include: { creator: { select: publicUser } },
  });
  if (!sub) throw notFound("Checkout session not found");
  return sub;
}

/** The mock provider's checkout page reads this to show what is being paid for. */
billing.get("/checkout/:sessionId", requireAuth, async (req, res) => {
  const sub = await pendingSession(String(req.params.sessionId));
  if (sub.subscriberId !== me(req).id) throw forbidden("This checkout belongs to someone else");
  res.json({ sessionId: sub.providerRef, status: sub.status, priceCents: sub.priceCents, creator: sub.creator });
});

const payBody = z.object({
  cardNumber: z.string().transform((s) => s.replace(/\s+/g, "")),
  billingName: z.string().trim().min(2).max(80),
  billingAddress: z.string().trim().min(4).max(200),
});

/** Stands in for the provider charging the card. On success it fires the signed webhook. */
billing.post("/checkout/:sessionId/pay", requireAuth, async (req: Request, res) => {
  const sub = await pendingSession(String(req.params.sessionId));
  if (sub.subscriberId !== me(req).id) throw forbidden("This checkout belongs to someone else");
  if (sub.status !== "pending") throw new HttpError(409, "This checkout is already paid");
  const body = payBody.parse(req.body);
  const outcome = TEST_CARDS[body.cardNumber as keyof typeof TEST_CARDS];
  if (!outcome) throw new HttpError(400, "Use a test card: 4242 4242 4242 4242 succeeds, 4000 0000 0000 0002 is declined");
  if (outcome === "declined") throw new HttpError(402, "Your card was declined");
  await sendWebhook(
    {
      type: "checkout.completed",
      sessionId: sub.providerRef,
      amountCents: sub.priceCents,
      last4: body.cardNumber.slice(-4),
      billingName: body.billingName,
      billingAddress: body.billingAddress,
    },
    handleWebhook,
  );
  res.json({ ok: true, creatorUsername: sub.creator.username });
});

/** Provider → API. Trusted only if the HMAC signature matches. */
async function handleWebhook(rawBody: string, signature: string | undefined) {
  if (!verifySignature(rawBody, signature)) throw new HttpError(400, "Bad signature");
  const event = JSON.parse(rawBody) as CheckoutCompleted;
  if (event.type !== "checkout.completed") return { ignored: true };
  const sub = await db.subscription.findUnique({ where: { providerRef: event.sessionId } });
  if (!sub) throw notFound("Unknown session");
  if (sub.status === "active") return { ok: true, duplicate: true };
  const periodEnd = new Date(Date.now() + 30 * 24 * 3600 * 1000);
  await db.$transaction([
    db.subscription.update({ where: { id: sub.id }, data: { status: "active", currentPeriodEnd: periodEnd } }),
    db.invoice.create({
      data: {
        subscriptionId: sub.id,
        amountCents: event.amountCents,
        last4: event.last4,
        billingName: event.billingName,
        billingAddress: event.billingAddress,
      },
    }),
  ]);
  return { ok: true };
}

billing.post("/webhook", async (req: Request & { rawBody?: string }, res) => {
  res.json(await handleWebhook(req.rawBody ?? "", req.header("x-signature")));
});
