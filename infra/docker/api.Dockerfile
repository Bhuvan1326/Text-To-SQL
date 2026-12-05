# syntax=docker/dockerfile:1

# ---------- Base ----------
FROM node:22-slim AS base
RUN corepack enable && corepack prepare pnpm@9 --activate
WORKDIR /repo

# ---------- Dependencies (workspace-aware, cached layer) ----------
FROM base AS deps
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml* ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/query-engine/package.json packages/query-engine/package.json
COPY packages/database-adapters/package.json packages/database-adapters/package.json
COPY packages/security/package.json packages/security/package.json
COPY packages/ui/package.json packages/ui/package.json
RUN pnpm install --frozen-lockfile --filter=@querypilot/api... || pnpm install --filter=@querypilot/api...

# ---------- Build ----------
FROM deps AS build
COPY tsconfig.base.json tsconfig.json ./
COPY packages ./packages
COPY apps/api ./apps/api
RUN pnpm --filter=@querypilot/shared --filter=@querypilot/query-engine \
      --filter=@querypilot/database-adapters --filter=@querypilot/security build
RUN pnpm --filter=@querypilot/api build
# Prune devDependencies out of node_modules for a lean runtime image.
RUN pnpm --filter=@querypilot/api deploy --prod /out

# ---------- Runtime ----------
FROM node:22-slim AS runtime
ENV NODE_ENV=production
RUN groupadd -r querypilot && useradd -r -g querypilot querypilot
WORKDIR /app
COPY --from=build /out/dist ./dist
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/package.json ./package.json
RUN mkdir -p /tmp/querypilot-workspaces && chown -R querypilot:querypilot /app /tmp/querypilot-workspaces
USER querypilot

EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=5 \
  CMD node -e "fetch('http://localhost:4000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/server.js"]
