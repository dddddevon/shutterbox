# Deploying Shutterbox

Shutterbox can run on **Vercel** (recommended, set up below), on **Render**, or anywhere that runs
the Docker image. Whatever the host, the app needs three things: the React pages, the API, and a
PostgreSQL database.

## Why a frontend-only deploy shows "Request failed (404)"

If the host serves only the built React pages, the pages load but every call to `/api/...` has
nothing behind it, so every page that loads data fails with a 404. This repository includes the files that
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
   because `vercel.json` sets them. The Node.js version comes from `package.json` (22.x), so the
   dashboard's Node setting doesn't matter.
2. **Database.** Project → **Storage** → **Create Database** → **Neon** (Postgres), or if there's
   no Storage item, **Integrations → Browse Marketplace → Neon**. Create it and **connect it to this
   project** for all environments. This adds `DATABASE_URL` and
   `DATABASE_URL_UNPOOLED` automatically.
3. **Environment variables.** Project → **Settings → Environment Variables**, add:

   | Name | Value |
   |---|---|
   | `JWT_SECRET` | a long random string (signs the "Viewing as" cookie) |
   | `WEBHOOK_SECRET` | another long random string (signs payment events) |
   | `LAB_MODE` | `vuln` (flaws on) or `secure` (all checks on) |

4. **Redeploy.** **Deployments** → the latest one → **⋯ → Redeploy**. The build log should show
   `All migrations have been successfully applied` and `Seeded 6 users and 11 posts`.
5. **Open the site.** It opens straight into the feed as `eve`. Use **Viewing as** to switch users.

Everything else on the Vercel project page (Fluid Compute, Deployment Protection, Function Region,
analytics) can stay at its default.

## If a deployment fails or the old site still shows

A failed deployment never replaces the live one, so the site keeps showing the last version that
built. Open the failed deployment in Vercel and read its build log:

- **`Missing script: "vercel-install"`**: Root Directory is set to `frontend`. Clear it (step 1).
- **`DATABASE_URL is not set`** (a warning) or the site says **"The database isn't connected"**:
  connect Neon (step 2) and redeploy.

## Keeping a public lab safe

A deployed lab is reachable by anyone who has the link, and the flaws are real. The data is fake,
so the main risks are strangers changing it or uploading their own pictures. To keep it tidy:

- Don't type real personal details into profiles, messages or the mock checkout.
- Set `LAB_MODE=secure` (and redeploy) when you aren't demonstrating the flaws.
- Reset the data after demos, and delete the deployment when the project is over.

To run the exploit check against the deployed site:
```bash
cd backend
API_URL=https://your-app.vercel.app npm run lab:check
```

## Resetting the data

Switch **Viewing as** to `admin` → **Admin panel → Lab controls → Reset**. This also undoes what `lab:check` changes.

## Other hosts

- **Render:** **New → Blueprint** → pick the repository. `render.yaml` creates the web service
  and database. The free service sleeps when idle.
- **Any Docker host:** the root `Dockerfile` builds one image where Express serves both the API and
  the built pages. Give it `DATABASE_URL`, `JWT_SECRET`, `WEBHOOK_SECRET`, `TRUST_PROXY=1` and the
  lab variables.
