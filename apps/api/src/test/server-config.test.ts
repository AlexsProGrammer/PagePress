// Plan 19: limits, trust proxy, security headers, caching, compression and logs

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdir, rm, writeFile } from 'fs/promises';
import * as path from 'path';
import { Writable } from 'stream';
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import { ADMIN_IMPORT_MAP_HASH, adminContentSecurityPolicy, publicContentSecurityPolicy } from '@pagepress/types';
import Fastify from 'fastify';
import { buildApp } from '../app.js';
import { createTestApp, createUser, loginAs, logIn } from './helpers.js';
import { randomUUID } from 'crypto';
import { eq } from 'drizzle-orm';
import { db, getUploadsDir, initializeDatabase } from '../lib/db.js';
import { roles, users } from '../lib/schema.js';
import { parseTrustProxy, toFastifyTrustProxy } from '../lib/trust-proxy.js';
import { contentSecurityPolicyFor } from '../lib/security-headers.js';
import { LOG_REDACT_PATHS, maskSecrets } from '../lib/log-redaction.js';
import { getSetupToken } from '../lib/setup-token.js';
import { SESSION_COOKIE_NAME } from '../lib/session-cookie.js';

describe('TRUST_PROXY', () => {
  it.each([
    ['', false],
    ['false', false],
    ['true', true],
    ['1', 1],
    ['2', 2],
    ['10.0.0.1', ['10.0.0.1']],
    ['10.0.0.0/8', ['10.0.0.0/8']],
    ['loopback, 172.16.0.0/12', ['loopback', '172.16.0.0/12']],
    ['fd00::/8', ['fd00::/8']],
    ['uniquelocal', ['uniquelocal']],
  ])('reads "%s" as %j', (raw, expected) => {
    expect(parseTrustProxy(raw)).toEqual(expected);
  });

  it.each([
    ['0', 'trusts no proxy'],
    ['-1', 'is not valid'],
    ['yes', 'is not valid'],
    ['10.0.0.256', 'is not valid'],
    ['10.0.0.0/33', 'is not valid'],
    ['fd00::/129', 'is not valid'],
    ['10.0.0.1,', 'is not valid'],
    ['10.0.0.0/8/8', 'is not valid'],
  ])('refuses "%s"', (raw, message) => {
    expect(() => parseTrustProxy(raw)).toThrow(message);
  });
});

describe('environment', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  /** Read the environment again, as a start of the server does. A refused value stops the start */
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

  it('reads CORS_ORIGINS as a list of origins, and empty means none', async () => {
    expect((await loadEnv({ CORS_ORIGINS: '' })).CORS_ORIGINS).toEqual([]);
    expect((await loadEnv({ CORS_ORIGINS: 'https://shop.example.com, http://localhost:5173' })).CORS_ORIGINS)
      .toEqual(['https://shop.example.com', 'http://localhost:5173']);
  });

  it('refuses a CORS origin with a path', async () => {
    await expect(loadEnv({ CORS_ORIGINS: 'https://shop.example.com/cart' })).rejects.toThrow(/without a path/);
  });

  it('refuses an invalid TRUST_PROXY at start', async () => {
    await expect(loadEnv({ TRUST_PROXY: 'maybe' })).rejects.toThrow(/TRUST_PROXY "maybe"/);
  });
});

describe('security headers', () => {
  it('gives the admin the strict policy', () => {
    const policy = adminContentSecurityPolicy();
    expect(policy).toContain(`script-src 'self' '${ADMIN_IMPORT_MAP_HASH}';`);
    expect(policy).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(policy).toContain("img-src 'self' https: data: blob:");
    expect(policy).toContain("object-src 'none'");
    expect(policy).toContain('https://www.youtube-nocookie.com');
    expect(policy).toContain('https://player.vimeo.com');
  });

  it('allows what Vite needs for hot reload only in the dev server policy', () => {
    const dev = adminContentSecurityPolicy({ devServer: true });
    expect(dev).toMatch(/script-src 'self' 'unsafe-inline'/);
    expect(dev).toContain('connect-src \'self\' ws: wss:');
    expect(adminContentSecurityPolicy()).not.toContain('ws:');
  });

  it('lets the admin frame its own previews, which are same-origin', () => {
    // Plan 20: without 'self' the template and version previews of the admin were blocked
    expect(adminContentSecurityPolicy()).toContain("frame-src 'self' https://www.youtube-nocookie.com");
  });

  it('lets the public site use inline and https scripts and styles, but only the video frames and no objects', () => {
    const policy = publicContentSecurityPolicy();
    expect(policy).toContain("script-src 'self' 'unsafe-inline' https:");
    expect(policy).toContain("style-src 'self' 'unsafe-inline' https:");
    expect(policy).toContain('frame-src https://www.youtube-nocookie.com https://www.youtube.com https://player.vimeo.com https://www.openstreetmap.org https://challenges.cloudflare.com;');
    expect(policy).toContain("object-src 'none'");
    expect(policy).toContain("base-uri 'self'");
    expect(policy).toContain("frame-ancestors 'self'");
    expect(policy).not.toContain('upgrade-insecure-requests');
  });

  it('picks the policy by address', () => {
    expect(contentSecurityPolicyFor('/pp-admin')).toBe(adminContentSecurityPolicy());
    expect(contentSecurityPolicyFor('/pp-admin/api/pages?x=1')).toBe(adminContentSecurityPolicy());
    expect(contentSecurityPolicyFor('/about-us')).toBe(publicContentSecurityPolicy());
    // A page whose address only starts with the same letters is public
    expect(contentSecurityPolicyFor('/pp-administrators')).toBe(publicContentSecurityPolicy());
  });

  describe('on answers', () => {
    let app: FastifyInstance;

    beforeAll(async () => {
      app = await createTestApp();
    });

    afterAll(async () => {
      await app.close();
    });

    it('sends the policy and no HSTS over plain HTTP', async () => {
      const response = await app.inject({ url: '/pp-admin/api/health' });
      expect(response.headers['content-security-policy']).toBe(adminContentSecurityPolicy());
      expect(response.headers['strict-transport-security']).toBeUndefined();
      expect(response.headers['x-content-type-options']).toBe('nosniff');
    });

    it('does not send CORS headers to a site that is not in CORS_ORIGINS', async () => {
      const response = await app.inject({
        url: '/pp-admin/api/health',
        headers: { origin: 'https://evil.example' },
      });
      expect(response.headers['access-control-allow-origin']).toBeUndefined();
    });
  });
});

describe('caching and compression', () => {
  let app: FastifyInstance;
  let session: Awaited<ReturnType<typeof loginAs>>;
  const uploadName = 'plan19-cache-test.txt';

  beforeAll(async () => {
    app = await createTestApp();
    // The first account is made through the setup, so the database has its owner
    await app.inject({
      method: 'POST',
      url: '/pp-admin/api/auth/register',
      payload: { username: 'owner', email: 'owner@example.test', password: 'Test-Password-1', siteName: 'Test Site', setupToken: getSetupToken() },
    });
    session = await loginAs(app, 'super_admin');
    const created = await app.inject({
      method: 'POST',
      url: '/pp-admin/api/pages',
      cookies: session.cookies,
      payload: { title: 'Start', published: true, isHomepage: true },
    });
    expect(created.statusCode).toBe(201);
    await mkdir(getUploadsDir(), { recursive: true });
    await writeFile(path.join(getUploadsDir(), uploadName), 'hello');
  });

  afterAll(async () => {
    await rm(path.join(getUploadsDir(), uploadName), { force: true });
    await app.close();
  });

  it('lets the browser keep a public page only after asking again, and answers 304 when it has not changed', async () => {
    const first = await app.inject({ url: '/' });
    expect(first.statusCode).toBe(200);
    expect(first.headers['cache-control']).toBe('no-cache');
    const etag = first.headers.etag as string;
    expect(etag).toMatch(/^W\/"/);

    const again = await app.inject({ url: '/', headers: { 'if-none-match': etag } });
    expect(again.statusCode).toBe(304);
    expect(again.body).toBe('');

    const weak = await app.inject({ url: '/', headers: { 'if-none-match': `"other", ${etag.replace('W/', '')}` } });
    expect(weak.statusCode).toBe(304);
  });

  it('compresses the page for a browser that accepts it', async () => {
    const response = await app.inject({ url: '/', headers: { 'accept-encoding': 'gzip, br' } });
    expect(['br', 'gzip']).toContain(response.headers['content-encoding']);
    expect(String(response.headers.vary).toLowerCase()).toContain('accept-encoding');
  });

  it('does not send uploads or pages with a visitor\'s own data to a cache', async () => {
    const upload = await app.inject({ url: `/uploads/${uploadName}` });
    expect(upload.statusCode).toBe(200);
    expect(upload.headers['cache-control']).toBe('no-cache');
    expect(upload.headers.etag).toBeDefined();
  });

  it('keeps the strict policy of the uploaded SVG sandbox', async () => {
    await writeFile(path.join(getUploadsDir(), 'plan19-sandbox.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    const svg = await app.inject({ url: '/uploads/plan19-sandbox.svg' });
    expect(svg.headers['content-security-policy']).toBe('sandbox');
    await rm(path.join(getUploadsDir(), 'plan19-sandbox.svg'), { force: true });
  });

  it('does not serve a file outside the uploads or fonts folder, however the path is encoded', async () => {
    // Plan 20: @fastify/static was updated across a major version. A file next to the uploads folder must stay private
    const outside = path.join(getUploadsDir(), '..', 'plan20-outside.txt');
    await writeFile(outside, 'PLAN20-SECRET');
    try {
      const urls = [
        '/uploads/../plan20-outside.txt',
        '/uploads/..%2Fplan20-outside.txt',
        '/uploads/%2e%2e%2Fplan20-outside.txt',
        '/uploads/..%5Cplan20-outside.txt',
        '/uploads/%252e%252e%252Fplan20-outside.txt',
        '/fonts/..%2Fplan20-outside.txt',
      ];
      for (const url of urls) {
        const response = await app.inject({ url });
        expect(response.body, url).not.toContain('PLAN20-SECRET');
        expect(response.statusCode, url).not.toBe(200);
      }
    } finally {
      await rm(outside, { force: true });
    }
  });

  it('answers the health check with the status only, and details for those who may read settings', async () => {
    const anonymous = await app.inject({ url: '/pp-admin/api/health' });
    expect(anonymous.json()).toEqual({ success: true, data: { status: 'ok' } });

    const allowed = await app.inject({ url: '/pp-admin/api/health', cookies: session.cookies });
    expect(allowed.json().data.uptime).toEqual(expect.any(Number));
    expect(allowed.json().data.memory).toBeDefined();
  });

  it('does not expose the details to a user without settings.read', async () => {
    // A custom role with pages only: every built-in role may read the settings
    const roleId = randomUUID();
    await db.insert(roles).values({ id: roleId, name: `No settings ${roleId.slice(0, 8)}`, permissions: { 'pages.read': true } });
    const user = await createUser('viewer');
    await db.update(users).set({ roleId }).where(eq(users.id, user.id));
    const withoutSettings = await logIn(app, user);

    const response = await app.inject({ url: '/pp-admin/api/health', cookies: withoutSettings.cookies });
    expect(response.json().data).toEqual({ status: 'ok' });
  });
});

describe('limits', () => {
  /** A new server, so that each test starts with empty counters */
  async function limitedApp(): Promise<FastifyInstance> {
    await initializeDatabase();
    const app = await buildApp({ rateLimit: true });
    await app.ready();
    return app;
  }

  it('does not limit pages, uploads or fonts', async () => {
    const app = await limitedApp();
    try {
      for (let i = 0; i < 500; i++) {
        const response = await app.inject({ url: i % 2 ? '/' : '/uploads/missing.png' });
        expect(response.statusCode).not.toBe(429);
      }
    } finally {
      await app.close();
    }
  }, 60_000);

  it('limits the admin API to 600 requests a minute, counted by address for visitors', async () => {
    const app = await limitedApp();
    try {
      for (let i = 0; i < 600; i++) {
        expect((await app.inject({ url: '/pp-admin/api/health' })).statusCode).not.toBe(429);
      }
      const response = await app.inject({ url: '/pp-admin/api/health' });
      expect(response.statusCode).toBe(429);
      expect(response.json().error).toMatch(/Too many requests/);
    } finally {
      await app.close();
    }
  }, 60_000);

  it('limits the login to 10 attempts a minute, even when the session cookie changes', async () => {
    const app = await limitedApp();
    try {
      for (let i = 0; i < 10; i++) {
        const response = await app.inject({
          method: 'POST',
          url: '/pp-admin/api/auth/login',
          payload: {},
          cookies: { [SESSION_COOKIE_NAME]: `new-token-${i}` },
        });
        expect(response.statusCode).not.toBe(429);
      }
      const response = await app.inject({ method: 'POST', url: '/pp-admin/api/auth/login', payload: {} });
      expect(response.statusCode).toBe(429);
    } finally {
      await app.close();
    }
  });
});

describe('logs', () => {
  /** The lines a pino logger with the server's redaction writes */
  function logLines(write: (log: FastifyBaseLogger) => void): string {
    let output = '';
    const stream = new Writable({ write(chunk, _encoding, done) { output += chunk.toString(); done(); } });
    // The same redaction as the server, which is set in buildApp
    const logger = Fastify({ logger: { level: 'info', stream, redact: { paths: LOG_REDACT_PATHS, censor: '[redacted]' } } }).log;
    write(logger);
    return output;
  }

  it('never writes cookies, passwords or the setup token', () => {
    const output = logLines((log) => {
      log.info({
        req: { headers: { cookie: `${SESSION_COOKIE_NAME}=secret-token` } },
        body: { password: 'Super-Secret-1', setupToken: 'setup-secret' },
        user: { passwordHash: '$2a$10$hash' },
      }, 'request');
    });
    expect(output).not.toContain('secret-token');
    expect(output).not.toContain('Super-Secret-1');
    expect(output).not.toContain('setup-secret');
    expect(output).not.toContain('$2a$10$hash');
    expect(output).toContain('[redacted]');
  });

  it('hides the tokens in an address', () => {
    expect(maskSecrets('/pp-admin/api/invites/validate/abc123')).toBe('/pp-admin/api/invites/validate/[redacted]');
    expect(maskSecrets('/x?token=abc&page=2')).toBe('/x?token=[redacted]&page=2');
    expect(maskSecrets('/about-us?utm=1')).toBe('/about-us?utm=1');
  });
});

describe('TRUST_PROXY with Fastify 5.12', () => {
  // Fastify 5.12 trusts nobody when it gets a number. The conversion must keep the hop count working
  async function clientAddress(trustProxy: boolean | string[] | ((address: string, hop: number) => boolean)) {
    const server = Fastify({ trustProxy });
    server.get('/', (request) => ({ ip: request.ip }));
    const response = await server.inject({
      method: 'GET',
      url: '/',
      remoteAddress: '10.9.9.9',
      headers: { 'x-forwarded-for': '203.0.113.7' },
    });
    await server.close();
    return (response.json() as { ip: string }).ip;
  }

  it('reads the visitor address from X-Forwarded-For behind one proxy', async () => {
    expect(await clientAddress(toFastifyTrustProxy(1))).toBe('203.0.113.7');
  });

  it('ignores X-Forwarded-For when no proxy is trusted', async () => {
    expect(await clientAddress(toFastifyTrustProxy(false))).toBe('10.9.9.9');
  });

  it('passes lists and true through unchanged', () => {
    expect(toFastifyTrustProxy(['10.0.0.0/8'])).toEqual(['10.0.0.0/8']);
    expect(toFastifyTrustProxy(true)).toBe(true);
  });

  it('trusts exactly as many hops as the number says', () => {
    const trust = toFastifyTrustProxy(2) as (address: string, hop: number) => boolean;
    expect([trust('10.0.0.1', 0), trust('10.0.0.2', 1), trust('10.0.0.3', 2)]).toEqual([true, true, false]);
  });
});
