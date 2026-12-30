// Production refuses to start without real secrets

import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
});

/** Read the environment again, as a start of the server does */
async function loadEnv(values: Record<string, string>) {
  for (const [key, value] of Object.entries(values)) vi.stubEnv(key, value);
  const errors: string[] = [];
  vi.spyOn(console, 'error').mockImplementation((message) => void errors.push(String(message)));
  vi.spyOn(process, 'exit').mockImplementation(() => {
    throw new Error(errors.join('\n'));
  });
  vi.resetModules();
  return (await import('../lib/env.js')).env;
}

describe('environment', () => {
  it.each(['', 'short'])('refuses to start in production with the secret "%s"', async (secret) => {
    await expect(loadEnv({ NODE_ENV: 'production', COOKIE_SECRET: secret })).rejects.toThrow(/openssl rand -hex 32/);
  });

  it('starts in production with a secret, and in development without one', async () => {
    const secret = 'a'.repeat(64);
    expect((await loadEnv({ NODE_ENV: 'production', COOKIE_SECRET: secret })).COOKIE_SECRET).toBe(secret);
    expect((await loadEnv({ NODE_ENV: 'development', COOKIE_SECRET: '' })).COOKIE_SECRET).toHaveLength(64);
  });

  it('reads TRUST_PROXY=false as false', async () => {
    expect((await loadEnv({ TRUST_PROXY: 'false' })).TRUST_PROXY).toBe(false);
    expect((await loadEnv({ TRUST_PROXY: 'true' })).TRUST_PROXY).toBe(true);
  });
});
