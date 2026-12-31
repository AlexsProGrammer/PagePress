import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Each app has its own test settings (environment, setup files)
    projects: ['apps/api', 'apps/admin', 'plugins/shop'],
    coverage: {
      provider: 'v8',
      include: ['apps/*/src/**/*.{ts,tsx}'],
      exclude: ['**/*.test.{ts,tsx}', 'apps/api/src/test/**'],
    },
  },
});
