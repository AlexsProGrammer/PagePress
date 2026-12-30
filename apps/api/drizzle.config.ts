// PagePress v0.0.25 - 2026-12-30
// Used by `pnpm db:generate` and `pnpm db:studio`. Migrations are applied by lib/migrate.ts

import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './src/lib/schema.ts',
  // Inside src, so that the folder has the same place relative to lib/ in src and in dist
  out: './src/drizzle',
  dialect: 'sqlite',
  dbCredentials: {
    url: `file:${process.env.DATABASE_URL ?? './data/pagepress.db'}`,
  },
});
