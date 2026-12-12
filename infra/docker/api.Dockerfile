# syntax=docker/dockerfile:1

FROM node:22-slim AS base
RUN corepack enable && corepack prepare pnpm@12 --activate
WORKDIR /repo

FROM base AS deps
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml* ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/query-engine/package.json packages/query-engine/package.json
COPY packages/database-adapters/package.json packages/database-adapters/package.json
COPY packages/security/package.json packages/security/package.json
COPY packages/ui/package.json packages/ui/package.json
RUN pnpm install --frozen-lockfile --filter=@text-to-sql/api... || pnpm install --filter=@text-to-sql/api...

FROM deps AS build
COPY tsconfig.base.json tsconfig.json ./
COPY packages ./packages
COPY apps/api ./apps/api
RUN pnpm --filter=@text-to-sql/shared --filter=@text-to-sql/query-engine \
      --filter=@text-to-sql/database-adapters --filter=@text-to-sql/security build
RUN pnpm --filter=@text-to-sql/api build
RUN pnpm --filter=@text-to-sql/api deploy --prod /out

FROM node:22-slim AS runtime
ENV NODE_ENV=production
RUN groupadd -r text-to-sql && useradd -r -g text-to-sql text-to-sql
WORKDIR /app
COPY --from=build /out/dist ./dist
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/package.json ./package.json
RUN mkdir -p /tmp/text-to-sql-workspaces && chown -R text-to-sql:text-to-sql /app /tmp/text-to-sql-workspaces
USER text-to-sql

EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=5 \
  CMD node -e "fetch('http://localhost:4000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/server.js"]
