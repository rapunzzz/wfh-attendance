FROM node:24-bookworm-slim AS deps
WORKDIR /app/backend
COPY backend/package*.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

FROM deps AS build
COPY backend/ ./
RUN npm run build:all

FROM node:24-bookworm-slim AS tools
WORKDIR /app/backend
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*
COPY --from=deps /app/backend/node_modules ./node_modules
COPY backend/package.json ./package.json
COPY backend/scripts/ ./scripts/
COPY backend/apps/ ./apps/
COPY backend/libs/ ./libs/
COPY docker/setup.mjs /app/docker/setup.mjs
USER node

FROM node:24-bookworm-slim AS runtime
WORKDIR /app/backend
COPY backend/package*.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --no-audit --no-fund \
    && mkdir -p /var/lib/wfh/photos \
    && chown node:node /var/lib/wfh/photos
COPY --from=build /app/backend/dist ./dist
USER node
