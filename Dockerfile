# PagePress v0.0.40 - 2026-12-31
# One image: the API, which also serves the admin and the public site

# ===== Build =====
FROM node:26-alpine AS builder

# Keep in step with "packageManager" in package.json
RUN npm install -g pnpm@12.14.0

WORKDIR /app

# The manifests first, so that the packages are only installed again when they change
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json ./apps/api/
COPY apps/admin/package.json ./apps/admin/
COPY packages/types/package.json ./packages/types/
COPY packages/blocks/package.json ./packages/blocks/
COPY packages/plugin-sdk/package.json ./packages/plugin-sdk/
COPY packages/cli/package.json ./packages/cli/
COPY packages/create-pagepress-plugin/package.json ./packages/create-pagepress-plugin/
COPY plugins/shop/package.json ./plugins/shop/
RUN pnpm install --frozen-lockfile

COPY packages/ ./packages/
COPY apps/ ./apps/
COPY plugins/ ./plugins/
# Builds in order of dependency, then collects the production packages of the API
RUN pnpm build && \
    pnpm --filter api --prod --legacy deploy /prod

# ===== Run =====
FROM node:26-alpine AS runner

# su-exec lets the start script give up root
RUN apk add --no-cache su-exec

WORKDIR /app/apps/api

# The same layout as the repository: the version and the admin are found by relative paths
COPY --from=builder /app/package.json /app/package.json
COPY --from=builder /prod/node_modules ./node_modules
COPY --from=builder /app/apps/api/package.json ./
COPY --from=builder /app/apps/api/dist ./dist
COPY --from=builder /app/apps/admin/dist /app/apps/admin/dist
COPY --chmod=755 docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

# Database, uploads, fonts and backups
RUN mkdir -p /app/data && chown node:node /app/data
VOLUME /app/data

ENV NODE_ENV=production \
    PORT=3000 \
    DATABASE_URL=/app/data/pagepress.db

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --start-interval=2s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/pp-admin/api/health/ready').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "dist/index.js"]
