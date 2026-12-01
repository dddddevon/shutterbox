# IDOR-5 · Other subscribers' invoices

| | |
|---|---|
| Type | Horizontal, read (PII and financial data) |
| Endpoint | `GET /api/invoices/:id` |
| Code | `backend/src/routes/subscriptions.ts`, route marked `IDOR-5` |
| Impact | Leaks billing name, home address, card last four digits, and which creators a person pays for |

## How to find it
1. As `eve` (the default user), subscribe to leo with test card `4242 4242 4242 4242`.
2. Open **Settings → Subscriptions and receipts** and click the receipt. The URL is `/invoices/3`.
3. Change it to `/invoices/1` and `/invoices/2`.

## Proof
```http
GET /api/invoices/1 HTTP/1.1
Cookie: sb_session=<eve's sb_session cookie, or none: eve is the default>

HTTP/1.1 200 OK
{"id":1,"amountCents":499,"last4":"4242","billingName":"Sam Rivera",
 "billingAddress":"12 Fake Street, Springfield",
 "subscription":{"subscriber":{"username":"sam"},"creator":{"username":"mia"}}}
```

## Fix
```ts
if (inv.subscription.subscriberId !== me(req).id) throw forbidden("This isn't your invoice");
```
Defence in depth: use random IDs (UUIDs) for invoices so they can't be counted, but never rely on that alone.

## Verify
In secure mode the request returns `403 {"error":"This isn't your invoice"}`.
