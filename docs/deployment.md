# Deploying Shutterbox

Shutterbox can run on **Vercel** (recommended, set up below), on **Render**, or anywhere that runs
the Docker image. Whatever the host, the app needs three things: the React pages, the API, and a
PostgreSQL database.

## Why a frontend-only deploy shows "Request failed (404)"

If the host serves only the built React pages, the pages load but every call to `/api/...` has
nothing behind it, so sign-up and login fail with a 404. This repository includes the files that
tell Vercel to run the API as well, and the database has to be connected separately.

## How it works on Vercel

```
                 https://your-app.vercel.app
                              │
                    ┌─────────▼──────────┐
                    │  Vercel routing    │   (vercel.json)
                    └───┬────────────┬───┘
          /api/*        │            │   everything else
                        ▼            ▼
   ┌───────────────────────────┐   ┌──────────────────────────┐
   │ Serverless function       │   │ CDN: frontend/dist       │
   │ api/index.ts → Express    │   │ (built React pages)      │
   │ (backend/src/app.ts)      │   └──────────────────────────┘
   └────────────┬──────────────┘
                │ DATABASE_URL
        ┌───────▼────────┐
        │ Neon Postgres  │   users, posts, photos, DMs, subscriptions
        └────────────────┘
```

1. **Install** (`npm run vercel-install`): installs `backend/` and `frontend/` packages.
2. **Build** (`scripts/vercel-build.sh`): generates the Prisma client, applies database migrations,
   seeds the lab data the first time, and builds the React pages into `frontend/dist`.
3. **Serve**: Vercel puts `frontend/dist` on its CDN and turns `api/index.ts` into a serverless
   function. `vercel.json` sends every `/api/...` request to that function, which is the same Express
   app you run locally, and sends any other path to `index.html` so React Router works.
4. **Data**: there's no lasting disk on serverless hosts, so photos are stored in the database
   (`Post.imageData`) and everything lives in Postgres. Uploads are limited to 4 MB, below Vercel's
   request size limit.
5. **Payments**: the mock provider hands its signed webhook event straight to the webhook handler
   in the same function, because a serverless function can't reliably call its own URL.
6. **Redeploy**: every push to GitHub builds and deploys again. Changing an environment variable
   needs a redeploy to take effect.

## Set it up on Vercel

All of this is in the Vercel website.

1. **Root Directory.** Project → **Settings → Build and Deployment** (called **General** in some
   versions). Make sure **Root Directory** is empty, meaning the repository root, *not* `frontend`.
   Framework Preset can be "Other". Leave the build, output and install command overrides off,
   because `vercel.json` sets them.
2. **Database.** Project → **Storage** → **Create Database** → **Neon** (Postgres) → create it
   and **connect it to this project** for all environments. This adds `DATABASE_URL` and
   `DATABASE_URL_UNPOOLED` automatically.
3. **Environment variables.** Project → **Settings → Environment Variables**, add:

   | Name | Value |
   |---|---|
   | `JWT_SECRET` | a long random string (signs login cookies) |
   | `WEBHOOK_SECRET` | another long random string (signs payment events) |
   | `LAB_MODE` | `vuln` (flaws on) or `secure` (all checks on) |
   | `LAB_GATE_PASSWORD` | a password only you know (see below) |

4. **Redeploy.** **Deployments** → the latest one → **⋯ → Redeploy**. The build log should show
   `All migrations have been successfully applied` and `Seeded 6 users and 11 posts`.
5. **Open the site.** Enter the lab password, then log in as `eve` / `password123` or create an
   account.

## The lab password

A deliberately vulnerable app on the public internet gets found by bots quickly. With
`LAB_GATE_PASSWORD` set, the API refuses every request until the visitor enters that password on
the "Security lab" screen. A cookie then remembers it for 30 days. Behind it the app works
normally. Keep it set whenever `LAB_MODE=vuln`.

Scripts can pass it as HTTP Basic auth (user `lab`). To run the exploit check against the deployed site:
```bash
cd backend
LAB_GATE_PASSWORD=yourpassword API_URL=https://your-app.vercel.app npm run lab:check
```

## Resetting the data

Log in as `admin` → **Admin panel → Lab controls → Reset**. This also undoes what `lab:check` changes.

## Other hosts

- **Render:** **New → Blueprint** → pick the repository. `render.yaml` creates the web service
  and database and asks for `LAB_GATE_PASSWORD`. The free service sleeps when idle.
- **Any Docker host:** the root `Dockerfile` builds one image where Express serves both the API and
  the built pages. Give it `DATABASE_URL`, `JWT_SECRET`, `WEBHOOK_SECRET`, `TRUST_PROXY=1` and the
  lab variables.
