# PagePress v0.0.20 - 2026-12-30

# ===== Build Stage =====
FROM node:22-alpine AS builder

# Install pnpm
RUN npm install -g pnpm@12.14.0

WORKDIR /app

# Copy workspace files
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/admin/package.json ./apps/admin/
COPY packages/ ./packages/

# Install dependencies
RUN pnpm install --frozen-lockfile --filter admin...

# Copy source code
COPY apps/admin/ ./apps/admin/

# Build the shared package and the application
RUN pnpm --filter @pagepress/types build && \
    pnpm --filter admin build

# ===== Production Stage =====
FROM nginx:alpine AS runner

# Copy built assets
COPY --from=builder /app/apps/admin/dist /usr/share/nginx/html

# Copy nginx configuration
COPY apps/admin/nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
