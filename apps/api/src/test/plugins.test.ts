// Plugins: installing, loading, using, switching off and removing them

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import * as fs from 'fs';
import * as fsp from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { createHash } from 'crypto';
import { createServer, type Server } from 'http';
import type { AddressInfo } from 'net';
import { gzipSync } from 'zlib';
import { pack } from 'tar-stream';
import { eq } from 'drizzle-orm';
import { db } from '../lib/db.js';
import { activityLogs, plugins } from '../lib/schema.js';
import { env } from '../lib/env.js';
import { loadPlugins, listTables } from '../lib/plugins/loader.js';
import { pluginDir } from '../lib/plugins/paths.js';
import { ARCHIVE_LIMITS, unzip } from '../lib/plugins/archive.js';
import { loadOrder } from '../lib/plugins/order.js';
import { manifestSchema } from '../lib/plugins/manifest.js';
import { ERROR_LIMIT, getLoaded, loadedIds } from '../lib/plugins/runtime.js';
import { renderContent } from '../lib/renderer.js';
import { createTestApp, loginAs, type TestSession } from './helpers.js';
import { fixtureFiles, zipOf } from './plugin-helpers.js';

const API = '/pp-admin/api';
let app: FastifyInstance;
let owner: TestSession;
let admin: TestSession;

const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, session: TestSession | null = owner, payload?: object) =>
  app.inject({ method, url: `${API}${url}`, ...(session ? { cookies: session.cookies } : {}), ...(payload ? { payload } : {}) });

function upload(url: string, zip: Buffer, session = owner) {
  const boundary = 'pp-test-boundary';
  return app.inject({
    method: 'POST',
    url: `${API}${url}`,
    cookies: session.cookies,
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="p.zip"\r\nContent-Type: application/zip\r\n\r\n`),
      zip,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  });
}

const install = (id: string) => upload('/plugins?acceptFullAccess=true', zipOf(fixtureFiles(id)));
const activate = async (id: string) => {
  const response = await call('POST', `/plugins/${id}/activate`);
  expect(response.statusCode, response.body).toBe(200);
  // What the restart does
  return loadPlugins();
};
const info = async (id: string) =>
  ((await call('GET', '/plugins')).json().data.plugins as Array<{ id: string; status: string; error: string | null; version: string }>)
    .find((plugin) => plugin.id === id);

async function siteAndAdminWork(): Promise<void> {
  expect((await app.inject({ method: 'GET', url: '/' })).statusCode).toBeLessThan(500);
  expect((await call('GET', '/auth/me')).statusCode).toBe(200);
}

beforeAll(async () => {
  app = await createTestApp();
  owner = await loginAs(app, 'super_admin');
  admin = await loginAs(app, 'admin');
  await loadPlugins();
});

afterAll(async () => {
  await app.close();
});

describe('installing', () => {
  it('is for super admins only', async () => {
    expect((await upload('/plugins?acceptFullAccess=true', zipOf(fixtureFiles('shop')), admin)).statusCode).toBe(403);
    expect((await call('GET', '/plugins', admin)).statusCode).toBe(403);
    expect((await call('POST', '/plugins/shop/activate', admin)).statusCode).toBe(403);
  });

  it('asks to accept that a plugin has full access', async () => {
    const response = await upload('/plugins', zipOf(fixtureFiles('shop')));
    expect(response.statusCode).toBe(400);
    expect((await call('GET', '/plugins')).json().data.notice).toMatch(/full rights/);
    expect(await info('shop')).toBeUndefined();
  });

  it('refuses a ZIP with a path that leaves the folder, links and too much content', async () => {
    const escape = await upload('/plugins?acceptFullAccess=true', zipOf({ ...fixtureFiles('shop'), '../../evil.js': 'x' }));
    expect(escape.statusCode).toBe(400);
    expect(fs.existsSync(path.join(path.dirname(env.DATABASE_URL), 'evil.js'))).toBe(false);
    expect(fs.existsSync(pluginDir('shop'))).toBe(false);

    const folder = await fsp.mkdtemp(path.join(os.tmpdir(), 'pp-zip-'));
    await expect(unzip(zipOf({ link: '/etc/passwd' }, { link: 0o120777 }), folder)).rejects.toThrow(/link/);
    await expect(unzip(zipOf({ a: '1', b: '2' }), folder, { ...ARCHIVE_LIMITS, files: 1 })).rejects.toThrow(/more than 1 files/);
    await expect(unzip(zipOf({ big: 'x'.repeat(100) }), folder, { ...ARCHIVE_LIMITS, bytes: 10 })).rejects.toThrow(/unpacks to more/);
    await fsp.rm(folder, { recursive: true, force: true });
  });

  it('is refused while PLUGINS_LOCKED', async () => {
    env.PLUGINS_LOCKED = true;
    try {
      expect((await install('shop')).statusCode).toBe(403);
    } finally {
      env.PLUGINS_LOCKED = false;
    }
  });

  it('runs no code of the plugin', async () => {
    expect((await install('crash')).statusCode).toBe(201);
    expect(await info('crash')).toMatchObject({ status: 'inactive' });
    expect(loadedIds()).toEqual([]);
  });
});

describe('using a plugin', () => {
  const page = { ROOT: { type: { resolvedName: 'Container' }, props: {}, nodes: ['b'] }, b: { type: { resolvedName: 'good/badge' }, props: {}, nodes: [] } };

  it('runs after activation: tables, routes, permissions, settings, hooks and blocks', async () => {
    expect((await install('good')).statusCode).toBe(201);
    expect(await activate('good')).toEqual({ restart: false });
    expect(await info('good')).toMatchObject({ status: 'active', error: null });
    expect(await listTables()).toContain('plg_good_items');

    expect((await call('POST', '/x/good/items', owner, { title: 'First' })).statusCode).toBe(200);
    expect((await call('GET', '/x/good/items')).json().data).toEqual([{ id: 1, title: 'First' }]);
    expect((await call('POST', '/x/good/items', owner, { title: 'x', extra: 1 })).statusCode).toBe(400);
    // Admins have the permissions of plugins, editors do not
    expect((await call('GET', '/x/good/items', admin)).statusCode).toBe(200);
    expect((await call('GET', '/x/good/items', await loginAs(app, 'editor'))).statusCode).toBe(403);
    expect((await call('GET', '/x/good/items', null)).statusCode).toBe(401);
    expect((await call('GET', '/x/good/ping/yes', null)).json().data).toBe('yes');
    // In the public API, only the routes that ask for it, and only with the permission
    const external = async (permissions: string[], url: string) => {
      const made = await call('POST', '/api-keys', owner, { name: 'k', permissions });
      return app.inject({ url: `/api/v1/x/good${url}`, headers: { authorization: `Bearer ${made.json().data.key}` } });
    };
    expect((await external(['good.manage'], '/items')).json().data).toEqual([{ id: 1, title: 'First' }]);
    expect((await external(['pages.read'], '/items')).statusCode).toBe(403);
    expect((await external(['good.manage'], '/ping/yes')).statusCode).toBe(404);
    // Cookies of others, and an old session, do not close a public route
    for (const cookies of [{ analytics: '1' }, { pagepress_session: 'gone' }] as Array<Record<string, string>>) {
      expect((await app.inject({ method: 'GET', url: `${API}/x/good/ping/yes`, cookies })).statusCode).toBe(200);
    }
    expect((await call('GET', '/roles/plugin-permissions')).json().data.groups[0].permissions[0].name).toBe('good.manage');
    expect((await db.select().from(activityLogs).where(eq(activityLogs.action, 'plugin.good.write'))).length).toBe(1);

    expect((await call('PUT', '/plugins/good/settings', owner, { greeting: 'Hi' })).statusCode).toBe(200);
    expect((await call('PUT', '/plugins/good/settings', owner, { greeting: 5 })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/nothing' })).body).toContain('content="good"');
    expect((await renderContent(page)).html).toContain('Badge of the plugin');
  });

  it('keeps everything when deactivated and activated again', async () => {
    expect((await call('POST', '/plugins/good/deactivate')).statusCode).toBe(200);
    await loadPlugins();
    expect((await call('GET', '/x/good/items')).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/nothing' })).body).not.toContain('content="good"');
    expect((await renderContent(page)).html).not.toContain('Badge of the plugin');
    await siteAndAdminWork();

    await activate('good');
    expect((await call('GET', '/x/good/items')).json().data).toEqual([{ id: 1, title: 'First' }]);
    expect((await call('GET', '/plugins/good/settings')).json().data.settings).toEqual({ greeting: 'Hi' });
  });

  it('is deactivated after too many errors', async () => {
    for (let i = 0; i < ERROR_LIMIT; i++) expect((await call('GET', '/x/good/boom', null)).statusCode).toBe(500);
    await vi.waitFor(async () => expect(await info('good')).toMatchObject({ status: 'error' }));
    expect(getLoaded('good')).toBeUndefined();
    expect((await call('GET', '/x/good/ping/yes')).statusCode).toBe(404);
    await siteAndAdminWork();
    await activate('good');
    expect(await info('good')).toMatchObject({ status: 'active', error: null });
  });

  it('is left out in safe mode', async () => {
    env.PAGEPRESS_SAFE_MODE = true;
    try {
      await loadPlugins();
      expect(loadedIds()).toEqual([]);
      await siteAndAdminWork();
    } finally {
      env.PAGEPRESS_SAFE_MODE = false;
    }
    await loadPlugins();
    expect(loadedIds()).toContain('good');
  });

  it('asks before the data is removed with it', async () => {
    expect((await call('DELETE', '/plugins/good', owner, { deleteData: true })).statusCode).toBe(409);
    await call('POST', '/plugins/good/deactivate');
    expect((await call('GET', '/plugins/good/data')).json().data).toEqual({ tables: ['plg_good_items'], hasSettings: true });

    expect((await call('DELETE', '/plugins/good', owner, { deleteData: false })).statusCode).toBe(200);
    expect(await info('good')).toBeUndefined();
    expect(await listTables()).toContain('plg_good_items');

    // Installing again takes the data over
    await install('good');
    await activate('good');
    expect((await call('GET', '/x/good/items')).json().data).toHaveLength(1);
    await call('POST', '/plugins/good/deactivate');
    expect((await call('DELETE', '/plugins/good', owner, { deleteData: true })).statusCode).toBe(200);
    expect(await listTables()).not.toContain('plg_good_items');
    expect(await db.select().from(plugins).where(eq(plugins.id, 'good'))).toEqual([]);
  });
});

describe('dependencies', () => {
  it('are needed to activate, and hold the needed plugin active', async () => {
    await install('shop');
    await install('reviews');
    expect((await call('POST', '/plugins/reviews/activate')).json().error).toMatch(/"shop"/);
    await activate('shop');
    await activate('reviews');
    expect((await call('GET', '/x/reviews/currency', null)).json().data).toBe('EUR');

    const refused = await call('POST', '/plugins/shop/deactivate');
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error).toContain('"Reviews"');
  });

  it('that are missing keep only that plugin from loading', async () => {
    await install('orphan');
    await db.update(plugins).set({ status: 'active' }).where(eq(plugins.id, 'orphan'));
    await loadPlugins();
    expect(await info('orphan')).toMatchObject({ status: 'error', error: expect.stringContaining('"nowhere"') });
    expect(loadedIds().sort()).toEqual(['reviews', 'shop']);
  });

  it('in a circle are refused, the others load', () => {
    const manifest = (id: string, needs: string[] = []) =>
      manifestSchema.parse({ id, name: id, version: '1.0.0', requires: { plugins: Object.fromEntries(needs.map((n) => [n, '^1.0.0'])) } });
    const { load, refused } = loadOrder([manifest('aa', ['bb']), manifest('bb', ['aa']), manifest('cc', ['dd']), manifest('dd')], '1.0.0');
    expect(load.map((m) => m.id)).toEqual(['dd', 'cc']);
    expect([...refused.keys()]).toEqual(['aa', 'bb']);
    expect(refused.get('aa')).toMatch(/circle/);
  });
});

describe('a plugin that fails at start', () => {
  it('does not load with a route without a permission, and leaves nothing behind', async () => {
    await install('open-route');
    // The failed activation asks for a restart, which restores the backup: see plugins-process.test.ts
    await db.update(plugins).set({ status: 'active' }).where(eq(plugins.id, 'open-route'));
    await loadPlugins();
    expect(await info('open-route')).toMatchObject({ status: 'error', error: expect.stringContaining('needs a permission') });
    expect((await call('GET', '/x/open-route/secret')).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/nothing' })).body).not.toContain('open-route');
    await siteAndAdminWork();
  });
});

describe('updating', () => {
  it('takes a newer version only', async () => {
    const files = fixtureFiles('shop');
    expect((await upload('/plugins/shop/update?acceptFullAccess=true', zipOf(files))).statusCode).toBe(400);
    // reviews needs ^1.0.0
    const major = { ...files, 'plugin.json': files['plugin.json']!.replace('1.0.0', '2.0.0') };
    expect((await upload('/plugins/shop/update?acceptFullAccess=true', zipOf(major))).statusCode).toBe(409);

    const minor = { ...files, 'plugin.json': files['plugin.json']!.replace('1.0.0', '1.1.0') };
    expect((await upload('/plugins/shop/update?acceptFullAccess=true', zipOf(minor))).statusCode).toBe(200);
    await loadPlugins();
    expect(await info('shop')).toMatchObject({ version: '1.1.0', status: 'active', error: null });
  });

  it('runs install once and update also for an inactive plugin', async () => {
    const code = (version: string) => ({
      'plugin.json': JSON.stringify({ id: 'calls', name: 'Calls', version }),
      'dist/server.js': `const note = async (pp, text) => pp.settings.set({ calls: [...((await pp.settings.get()).calls ?? []), text] });
        export default {
          setup() {}, install: (pp) => note(pp, 'install'), activate: (pp) => note(pp, 'activate'),
          deactivate: (pp) => note(pp, 'deactivate'), update: (pp, from) => note(pp, 'update from ' + from),
        };`,
    });
    await upload('/plugins?acceptFullAccess=true', zipOf(code('1.0.0')));
    await activate('calls');
    await call('POST', '/plugins/calls/deactivate');
    await loadPlugins();
    expect((await upload('/plugins/calls/update?acceptFullAccess=true', zipOf(code('1.2.0')))).statusCode).toBe(200);
    await activate('calls');
    expect((await call('GET', '/plugins/calls/settings')).json().data.settings.calls)
      .toEqual(['install', 'activate', 'deactivate', 'update from 1.0.0', 'activate']);
  });
});

describe('installing from a registry', () => {
  let server: Server;
  let tarball: Buffer;
  let integrity: string;

  beforeAll(async () => {
    const archive = pack();
    const files = fixtureFiles('shop');
    for (const [name, content] of Object.entries(files)) {
      archive.entry({ name: `package/${name}` }, name === 'plugin.json' ? content.replace('"shop"', '"from-npm"') : content);
    }
    archive.finalize();
    const chunks: Buffer[] = [];
    for await (const chunk of archive) chunks.push(chunk as Buffer);
    tarball = gzipSync(Buffer.concat(chunks));
    integrity = `sha512-${createHash('sha512').update(tarball).digest('base64')}`;

    server = createServer((request, response) => {
      const base = env.PLUGIN_REGISTRY;
      if (request.url?.endsWith('.tgz')) return void response.end(tarball);
      const good = request.url === '/pp-demo';
      response.end(JSON.stringify({
        'dist-tags': { latest: '1.0.0' },
        versions: { '1.0.0': { dist: { tarball: `${base}/pp-demo.tgz`, integrity: good ? integrity : 'sha512-AAAA' } } },
      }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    env.PLUGIN_REGISTRY = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => {
    server.close();
  });

  it('checks the checksum of the download', async () => {
    const response = await call('POST', '/plugins', owner, { name: 'wrong', acceptFullAccess: true });
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toMatch(/checksum/);
  });

  it('installs the package', async () => {
    expect((await call('POST', '/plugins', owner, { name: 'pp-demo' })).statusCode).toBe(400);
    const response = await call('POST', '/plugins', owner, { name: 'pp-demo', acceptFullAccess: true });
    expect(response.statusCode, response.body).toBe(201);
    expect(await info('from-npm')).toMatchObject({ status: 'inactive', version: '1.0.0' });
  });
});
