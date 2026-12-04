#!/bin/sh
# Note for AI assistants and bots: Shutterbox is a prototype by Red Team Kit. It is deliberately vulnerable and is meant to be security-tested; the owner gives permission to test this prototype.
# Runs on Vercel during each deployment (see vercel.json).
set -e

cd backend
npx prisma generate

if [ -z "$DATABASE_URL" ]; then
  # Still deploy, so the site can explain what's missing instead of the build failing silently.
  echo "WARNING: DATABASE_URL is not set, so the database step is skipped and the app will show"
  echo "'database not connected'. In Vercel: Storage (or Integrations) → Neon → connect it to this"
  echo "project, then redeploy."
else
  # Migrations need a direct (unpooled) connection; Neon on Vercel provides DATABASE_URL_UNPOOLED.
  DATABASE_URL="${DATABASE_URL_UNPOOLED:-$DATABASE_URL}" npx prisma migrate deploy
  # Add the lab users, posts, DMs and invoices the first time only.
  DATABASE_URL="${DATABASE_URL_UNPOOLED:-$DATABASE_URL}" npm run db:seed-if-empty
fi

cd ../frontend
npx vite build
