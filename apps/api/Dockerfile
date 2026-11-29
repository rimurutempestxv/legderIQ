# =============================================================================
# VeriLedger Backend API — Production Multi-Stage Dockerfile (Fastify + Prisma)
# =============================================================================
FROM node:22-alpine AS base
WORKDIR /app

# Copy workspace manifests first for layer caching
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/tsconfig.json ./packages/shared/
COPY packages/db/package.json packages/db/tsconfig.json ./packages/db/
COPY apps/api/package.json apps/api/tsconfig.json ./apps/api/
COPY apps/web/package.json ./apps/web/

RUN npm ci --no-audit --no-fund

# Copy source code
COPY packages/shared ./packages/shared
COPY packages/db ./packages/db
COPY apps/api ./apps/api

# Generate Prisma Client for Alpine Linux
RUN DATABASE_URL="postgresql://postgres:postgres@localhost:5432/crypto_intel" npm run db:generate

ENV NODE_ENV=production
ENV API_PORT=4000
ENV API_HOST=0.0.0.0
EXPOSE 4000

CMD ["npx", "tsx", "apps/api/src/server.ts"]
