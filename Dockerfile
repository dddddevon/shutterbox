# One-image production build: React is compiled to static files and served by the
# Express API, so the deployed site is a single service plus a PostgreSQL database.

# 1) Build the frontend
FROM node:22-bookworm-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npx vite build

# 2) API + built frontend
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci
COPY backend/prisma ./prisma
RUN npx prisma generate
COPY backend/tsconfig.json ./
COPY backend/src ./src
COPY backend/scripts ./scripts
COPY --from=web /web/dist /app/frontend/dist
ENV NODE_ENV=production
EXPOSE 4000
# On every start: apply database migrations, seed only if empty, then run the server.
CMD ["sh", "-c", "npx prisma migrate deploy && npm run db:seed-if-empty && npm start"]
