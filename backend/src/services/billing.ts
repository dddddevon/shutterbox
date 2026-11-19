// Mock payment provider. It behaves like a hosted checkout (Stripe Checkout, for example):
// the API creates a session, the browser pays on the provider's page, and the provider
// tells the API about the payment through a signed webhook. Swap this file for a real
// provider adapter (in test mode) without touching the routes.
import crypto from "node:crypto";

const SECRET = process.env.WEBHOOK_SECRET ?? "dev-webhook-secret";
const API_URL = process.env.API_URL ?? "http://localhost:4000";
const WEB_URL = process.env.WEB_URL ?? "http://localhost:5173";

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

/** What the provider does after a successful card payment: POST a signed event to our webhook. */
export async function sendWebhook(event: CheckoutCompleted) {
  const body = JSON.stringify(event);
  const res = await fetch(`${API_URL}/api/billing/webhook`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-signature": sign(body) },
    body,
  });
  if (!res.ok) throw new Error(`Webhook failed with ${res.status}`);
}
