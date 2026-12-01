#!/bin/sh
# Runs on Vercel during each deployment (see vercel.json).
set -e

if [ -z "$DATABASE_URL" ]; then
  echo "ERROR: DATABASE_URL is not set. In Vercel, open the project → Storage → connect a Postgres database (Neon), then redeploy." >&2
  exit 1
fi

cd backend
npx prisma generate
# Migrations need a direct (unpooled) connection; Neon on Vercel provides DATABASE_URL_UNPOOLED.
DATABASE_URL="${DATABASE_URL_UNPOOLED:-$DATABASE_URL}" npx prisma migrate deploy
# Add the lab users, posts, DMs and invoices the first time only.
DATABASE_URL="${DATABASE_URL_UNPOOLED:-$DATABASE_URL}" npm run db:seed-if-empty

cd ../frontend
npx vite build
