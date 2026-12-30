# PagePress v0.0.20 - 2026-12-30

# ===== Build Stage =====
FROM node:22-alpine AS builder

# Install pnpm
RUN npm install -g pnpm@12.14.0

WORKDIR /app

# Copy workspace files
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json ./apps/api/
COPY packages/ ./packages/

# Install dependencies
RUN pnpm install --frozen-lockfile --filter api...

# Copy source code
COPY apps/api/ ./apps/api/

# Build the shared package and the application, then collect production files
RUN pnpm --filter @pagepress/types build && \
    pnpm --filter api build && \
    pnpm --filter api --prod --legacy deploy /prod

# ===== Production Stage =====
FROM node:22-alpine AS runner

WORKDIR /app

# Create non-root user
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 pagepress

# Copy built application with its production dependencies
COPY --from=builder /prod/node_modules ./node_modules
COPY --from=builder /prod/package.json ./
COPY --from=builder /app/apps/api/dist ./dist

# Create data directory
RUN mkdir -p /app/data /app/uploads && \
    chown -R pagepress:nodejs /app

USER pagepress

EXPOSE 3000

ENV NODE_ENV=production
ENV PORT=3000
ENV DATABASE_URL=/app/data/pagepress.db

CMD ["node", "dist/index.js"]
