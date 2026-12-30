// PagePress v0.0.40 - 2026-12-31
// The built admin under /pp-admin/

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isAdminScreen, registerAdminFiles } from '../lib/admin-files.js';

describe('admin files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pagepress-admin-'));
  let server: FastifyInstance;

  beforeAll(async () => {
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<p>admin</p>');
    writeFileSync(join(dir, 'assets', 'app-1a2b.js'), 'export {}');
    server = Fastify();
    server.setNotFoundHandler((request, reply) =>
      server.adminIndex && isAdminScreen(request) ? server.adminIndex(request, reply) : reply.code(404).send('missing'));
    await registerAdminFiles(server, dir);
  });

  afterAll(async () => {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('gives the admin page for its own screens', async () => {
    for (const url of ['/pp-admin/', '/pp-admin/pages', '/pp-admin/builder/abc?x=1']) {
      const response = await server.inject(url);
      expect(response.body, url).toBe('<p>admin</p>');
      expect(response.headers['cache-control']).toBe('no-cache');
    }
    expect((await server.inject('/pp-admin')).headers.location).toBe('/pp-admin/');
  });

  it('caches hashed files for a year', async () => {
    const response = await server.inject('/pp-admin/assets/app-1a2b.js');
    expect(response.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });

  it('does not answer missing files or API addresses with the admin page', async () => {
    for (const url of ['/pp-admin/assets/old.js', '/pp-admin/favicon.ico', '/pp-admin/api/missing', '/pp-admin/assets/..%2f..%2fetc']) {
      expect((await server.inject(url)).body, url).not.toContain('admin</p>');
    }
  });
});
