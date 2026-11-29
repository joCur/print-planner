# syntax=docker/dockerfile:1

FROM node:26-alpine AS base
RUN npm install --global pnpm@12.23.0
WORKDIR /app

FROM base AS build
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile
RUN pnpm build

FROM base AS runtime
ENV NODE_ENV=production
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages ./packages
COPY apps/api ./apps/api
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --prod --filter "@print-planner/api..."
COPY --from=build /app/apps/web/dist ./apps/web/dist
# Named volumes inherit this ownership, so the unprivileged user can write uploads.
RUN mkdir -p /data/uploads && chown node:node /data/uploads

ENV PORT=3000 \
    WEB_DIST_DIR=/app/apps/web/dist \
    UPLOAD_DIR=/data/uploads
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
    CMD wget --quiet --spider http://localhost:3000/api/health || exit 1
CMD ["node", "apps/api/src/main.ts"]
