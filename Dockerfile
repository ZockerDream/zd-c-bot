# Gemeinsames Build-Image für bot und dashboard (pnpm-Monorepo).
FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY apps/bot/package.json apps/bot/
COPY apps/dashboard/package.json apps/dashboard/
COPY packages/shared/package.json packages/shared/
COPY packages/db/package.json packages/db/
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm -r build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app /app
USER node

FROM runtime AS bot
WORKDIR /app/apps/bot
CMD ["node", "dist/index.js"]

FROM runtime AS dashboard
WORKDIR /app/apps/dashboard
EXPOSE 3000
CMD ["node", "dist/index.js"]
