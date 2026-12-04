# Shutterbox

An ad-free photo-sharing app (feed, profiles, follows, likes, comments, DMs) with paid creator
subscriptions and an admin panel, built as a **security lab**. It contains six deliberate IDOR
(insecure direct object reference) flaws and one command-injection CTF challenge, all switched on
or off with one setting.

> **Run it on your own machine or an isolated lab VM only.** The flaws are real. Docker binds
> every port to `127.0.0.1`. Use the seeded fake data and test cards, never real accounts or cards.

## Quick start (Docker)

```bash
docker compose up --build
```
Open http://localhost:5173. The database is migrated and seeded on first start.

Switch modes by restarting with a different setting:
```bash
LAB_MODE=secure docker compose up -d api     # all access checks on
LAB_MODE=vuln   docker compose up -d api     # planted flaws on (default)
LAB_FLAWS=IDOR-1,IDOR-4 docker compose up -d api   # only some flaws open
```

## Quick start (without Docker)

Needs Node 22+ and PostgreSQL 16.
```bash
createdb shutterbox
cd backend
cp .env.example .env              # edit DATABASE_URL if needed
npm install
npx prisma migrate deploy
npm run db:seed
npm run dev                       # API on http://localhost:4000

cd ../frontend
npm install
npm run dev                       # app on http://localhost:5173
```

## Deploy it as a website

**Vercel:** the API runs as a serverless function (`api/index.ts`) next to the React pages, with a
Neon Postgres database connected from Vercel's Storage tab. **Render or any Docker host:** use
`render.yaml` or the root `Dockerfile`. Anyone with the link can use a deployed lab, so keep only
fake data in it. Step-by-step instructions and how it works: [docs/deployment.md](docs/deployment.md).

## Lab users

There is no sign-up, log-in or password. The site opens straight into the feed as **eve**, the
attacker. To see things from another user's side (a victim, or the admin panel), pick them in the
**Viewing as** menu at the bottom of the sidebar (top bar on phones).

| Username | Role | Why it exists |
|---|---|---|
| `admin` | admin | Admin panel |
| `mia` | creator, $4.99/mo | Has subscriber-only posts |
| `leo` | creator, $2.99/mo | Has subscriber-only posts |
| `sam` | user | Subscribes to mia, has an invoice and private DMs |
| `ava` | user, private account | Subscribes to leo, has an invoice and private DMs |
| `eve` | user | The attacker. Follows mia, pays for nothing |

Test cards on the mock checkout: `4242 4242 4242 4242` succeeds, `4000 0000 0000 0002` is declined.

## The flaws

| ID | What | Endpoint | Write-up |
|---|---|---|---|
| IDOR-1 | Premium content bypass | `GET /api/posts/:id` (+ image) | [docs](docs/idor-writeups/IDOR-1-premium-content-bypass.md) |
| IDOR-2 | Edit someone else's profile | `PATCH /api/users/:id` | [docs](docs/idor-writeups/IDOR-2-edit-any-profile.md) |
| IDOR-3 | Delete any post | `DELETE /api/posts/:id` | [docs](docs/idor-writeups/IDOR-3-delete-any-post.md) |
| IDOR-4 | Read other people's DMs | `GET /api/conversations/:id/messages` | [docs](docs/idor-writeups/IDOR-4-read-other-dms.md) |
| IDOR-5 | Other subscribers' invoices | `GET /api/invoices/:id` | [docs](docs/idor-writeups/IDOR-5-other-invoices.md) |
| IDOR-6 | Promote yourself to admin | `PATCH /api/admin/users/:id` | [docs](docs/idor-writeups/IDOR-6-promote-to-admin.md) |
| CMDI-1 | Command injection in the Ping tool (simulated shell, flag in `flag.txt`) | `POST /api/tools/ping` | [docs](docs/idor-writeups/CMDI-1-command-injection.md) |

Each one is a single `isVulnerable("IDOR-n")` (or `"CMDI-1"`) condition in a route file, so `grep -rn "IDOR-" backend/src`
shows you exactly where every flaw lives and what the secure check is.

### Check all flaws at once

With the API running:
```bash
cd backend
npm run lab:check    # logs in as eve and tries all six attacks, prints OPEN or CLOSED
npm run db:seed      # the check changes data, so reset afterwards
```
Expected: all `OPEN` with `LAB_MODE=vuln`, all `CLOSED` with `LAB_MODE=secure`.

## Architecture

See [docs/architecture.md](docs/architecture.md) for the diagrams (system, data model, request flows).

```
shutterbox/
├─ docker-compose.yml        local: postgres + api + web
├─ vercel.json               Vercel: build steps and /api routing
├─ api/index.ts              Vercel: serverless function wrapping the Express app
├─ scripts/vercel-build.sh   Vercel: migrate, seed once, build the pages
├─ Dockerfile                Docker hosts: one image, API serves the built React app
├─ render.yaml               one-click Render setup (web service + database)
├─ backend/                  Express + TypeScript + Prisma
│  ├─ prisma/schema.prisma   all tables
│  ├─ prisma/seed.ts         lab data
│  ├─ scripts/check-flaws.ts automated exploit check
│  └─ src/
│     ├─ app.ts              the Express app (routes, middleware, errors)
│     ├─ server.ts           runs app.ts as a normal server
│     ├─ middleware/         auth (which lab user you are), requireAdmin
│     ├─ lib/access.ts       every ownership / visibility rule
│     ├─ lib/lab.ts          LAB_MODE switch and flaw list
│     ├─ routes/             auth (Viewing as), users, posts, follows, messages, subscriptions, admin
│     └─ services/billing.ts mock payment provider with signed webhook
├─ frontend/                 React + Vite + Tailwind + TanStack Query
│  └─ src/
│     ├─ pages/              Feed, Explore, Profile, Post, NewPost, Messages, Settings, Invoice, Checkout
│     ├─ pages/admin/        Overview, Users, Reports, Subscriptions, Audit log, Lab controls
│     └─ components/         Layout, PostCard, shared UI
└─ docs/
   ├─ architecture.md
   ├─ deployment.md
   └─ idor-writeups/         one file per flaw: find, exploit, fix, verify
```
