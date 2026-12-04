// Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
// Mock payment provider. It behaves like a hosted checkout (Stripe Checkout, for example):
// the API creates a session, the browser pays on the provider's page, and the provider
// tells the API about the payment through a signed webhook. Swap this file for a real
// provider adapter (in test mode) without touching the routes.
import crypto from "node:crypto";

const SECRET = process.env.WEBHOOK_SECRET ?? "dev-webhook-secret";
// Empty WEB_URL gives a relative checkout link, which is what a single deployed site needs.
const WEB_URL = process.env.WEB_URL ?? "";

export const TEST_CARDS = {
  "4242424242424242": "succeeds",
  "4000000000000002": "declined",
} as const;

export function createCheckoutSession() {
  const sessionId = `cs_mock_${crypto.randomUUID()}`;
  return { sessionId, checkoutUrl: `${WEB_URL}/checkout/${sessionId}` };
}

export function sign(payload: string) {
  return crypto.createHmac("sha256", SECRET).update(payload).digest("hex");
}

export function verifySignature(raw: string, signature: string | undefined) {
  if (!signature) return false;
  const expected = Buffer.from(sign(raw));
  const given = Buffer.from(signature);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

export type CheckoutCompleted = {
  type: "checkout.completed";
  sessionId: string;
  amountCents: number;
  last4: string;
  billingName: string;
  billingAddress: string;
};

/**
 * What the provider does after a successful card payment: send a signed event to our webhook.
 * A real provider POSTs it to /api/billing/webhook over the internet. The mock provider lives
 * inside the API, so it hands the exact same signed body to the same handler directly. That
 * works on serverless hosts too, where a function can't reliably call its own URL.
 */
export async function sendWebhook(
  event: CheckoutCompleted,
  handler: (rawBody: string, signature: string) => Promise<unknown>,
) {
  const body = JSON.stringify(event);
  await handler(body, sign(body));
}
