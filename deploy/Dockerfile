# Build from the repository root: docker build -f deploy/Dockerfile .
FROM node:22-slim AS build
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY packages/cards/package.json packages/cards/
COPY packages/search/package.json packages/search/
COPY packages/rules/package.json packages/rules/
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter @tbld/web build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 RULES_DIR=/app/content/rules RUN_MIGRATIONS=true
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /repo/apps/web/public ./apps/web/public
COPY --from=build /repo/apps/web/drizzle ./apps/web/drizzle
COPY --from=build /repo/content ./content
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
