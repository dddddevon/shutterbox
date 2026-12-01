# Shutterbox architecture

## System

```mermaid
flowchart LR
  subgraph Client["Browser (React SPA, :5173)"]
    U["User pages: Feed, Explore, Profile, Post, DMs, Settings"]
    A["Admin pages: /admin/*"]
    C["MockPay checkout page"]
  end
  subgraph API["Express API (:4000)"]
    MW["loadUser (Viewing as cookie, eve by default) → requireAuth / requireAdmin"]
    R["routes: auth, users, posts, follows, conversations, subscriptions, invoices, billing, admin"]
    ACL{{"lib/access.ts checks (skipped per flaw when LAB_MODE=vuln)"}}
    PAY["services/billing.ts (mock provider, signed webhook)"]
  end
  PG[("PostgreSQL via Prisma<br/>(data and photos)")]
  U & A & C -->|"/api/*"| MW --> R --> ACL --> PG
  R --> PAY -->|"signed webhook"| R
```

Locally, Vite serves the pages and forwards `/api` to Express. On Vercel, the CDN serves the pages
and `/api/*` runs the same Express app as a serverless function (see [deployment.md](deployment.md)).

There are no accounts to create and no passwords. Every request acts as one of the seeded lab users:
eve by default, or whoever was picked in the "Viewing as" menu (`POST /api/auth/switch`, remembered
in a signed cookie). That cookie is the identity the IDOR checks compare against.

The browser never talks to the database. Every access rule is enforced in the API, in
`backend/src/lib/access.ts` and the route files. Hiding something in the UI is never the protection.

## Data model

| Table | Key fields | Notes |
|---|---|---|
| User | id, username, email, role (user/creator/admin), isPrivate, subscriptionPriceCents, bannedAt | A price makes the user a creator |
| Post | id, authorId, imageData, imageMime, caption, visibility (public/followers/subscribers) | Photos are stored in the database, so serverless hosts work |
| Comment, Like | postId, authorId/userId | |
| Follow | followerId, followingId | Composite key |
| Subscription | id, subscriberId, creatorId, status, priceCents, providerRef, currentPeriodEnd | `providerRef` is the checkout session id |
| Invoice | id, subscriptionId, amountCents, last4, billingName, billingAddress | Written only by the signed webhook |
| Conversation, Message | participants (many-to-many), senderId, body | |
| Report | postId, reporterId, reason, resolvedAt | Admin moderation queue |
| AuditLog | adminId, action, target | Every admin write |

IDs are sequential integers on purpose: it makes the IDOR flaws discoverable by counting.

## Request flows

### Viewing a subscriber-only post
```mermaid
sequenceDiagram
  participant B as Browser
  participant API
  participant DB
  B->>API: GET /api/posts/3 (cookie)
  API->>API: loadUser → me
  API->>DB: post 3 (author mia, visibility subscribers)
  API->>DB: active subscription me → mia?
  alt subscribed
    API-->>B: 200 post + imageUrl
  else not subscribed
    API-->>B: 403 { post: { locked: true } }
    B->>B: blurred lock screen + Subscribe
  end
```

### Subscribing
```mermaid
sequenceDiagram
  participant B as Browser
  participant API
  participant P as MockPay
  participant DB
  B->>API: POST /api/subscriptions {creatorId}
  API->>DB: subscription (pending, providerRef = session id)
  API-->>B: {checkoutUrl}
  B->>P: /checkout/:sessionId, pay with test card
  P->>API: signed checkout.completed event (HMAC)
  API->>API: verify signature
  API->>DB: subscription active, invoice created
  B->>API: GET /api/posts/3 → 200 unlocked
```

### The attack (LAB_MODE=vuln)
```mermaid
sequenceDiagram
  participant X as eve (no subscription)
  participant API
  X->>API: GET /api/posts/3
  Note over API: canView() skipped (IDOR-1)
  API-->>X: 200 full post
  X->>API: GET /api/posts/4, 5, 6 ...
```
