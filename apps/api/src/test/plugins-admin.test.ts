// What the admin needs of plugins: their browser files, the preview before installing, the settings
// form, the hook overview, and the import map with its hash in the security policy

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createHash } from 'crypto';
import * as fs from 'fs';
import { fileURLToPath } from 'url';
import { ADMIN_IMPORT_MAP_HASH, adminContentSecurityPolicy } from '@pagepress/types';
import { loadPlugins } from '../lib/plugins/loader.js';
import { pluginDir } from '../lib/plugins/paths.js';
import { createTestApp, loginAs, type TestSession } from './helpers.js';
import { fixtureFiles, uploadZip, zipOf } from './plugin-helpers.js';

const API = '/pp-admin/api';
let app: FastifyInstance;
let owner: TestSession;
let editor: TestSession;

const get = (url: string, session: TestSession | null = owner) =>
  app.inject({ method: 'GET', url: `${API}${url}`, ...(session ? { cookies: session.cookies } : {}) });
const zip = () => zipOf(fixtureFiles('showcase'));

beforeAll(async () => {
  app = await createTestApp();
  owner = await loginAs(app, 'super_admin');
  editor = await loginAs(app, 'editor');
  await loadPlugins();
});

afterAll(async () => {
  await app.close();
});

describe('before installing', () => {
  it('shows what a plugin brings without installing or running it', async () => {
    const response = await uploadZip(app, owner, '/plugins/inspect', zip());
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().data.plugin).toMatchObject({
      id: 'showcase', version: '1.0.0', icon: 'sparkles', installedVersion: null,
      provides: { blocks: ['showcase/note'], tables: ['plg_showcase_notes'], hooks: ['page.head'] },
    });
    expect(response.json().data.plugin.changelog).toContain('First version');
    expect(fs.existsSync(pluginDir('showcase'))).toBe(false);
  });

  it('is for super admins only', async () => {
    expect((await uploadZip(app, editor, '/plugins/inspect', zip())).statusCode).toBe(403);
    expect((await get('/plugins/hooks', editor)).statusCode).toBe(403);
  });
});

describe('a running plugin', () => {
  beforeAll(async () => {
    expect((await uploadZip(app, owner, '/plugins?acceptFullAccess=true', zip())).statusCode).toBe(201);
    const response = await app.inject({ method: 'POST', url: `${API}/plugins/showcase/activate`, cookies: owner.cookies });
    expect(response.statusCode, response.body).toBe(200);
    await loadPlugins();
  });

  it('lists its admin files for everybody who is logged in', async () => {
    expect((await get('/plugins/admin', null)).statusCode).toBe(401);
    const [plugin] = (await get('/plugins/admin', editor)).json().data.plugins;
    expect(plugin).toMatchObject({ id: 'showcase', name: 'Showcase' });
    expect(plugin.script).toMatch(/^\/pp-admin\/api\/plugin-assets\/showcase\/admin\.js\?v=\d+$/);
  });

  it('serves the script only to users, the stylesheet to everybody', async () => {
    expect((await get('/plugin-assets/showcase/admin.js', null)).statusCode).toBe(401);
    const script = await get('/plugin-assets/showcase/admin.js', editor);
    expect(script.headers['content-type']).toContain('text/javascript');
    expect((await get('/plugin-assets/showcase/client.css', null)).body).toContain('rebeccapurple');
    expect((await get('/plugin-assets/other/client.css', null)).statusCode).toBe(404);
  });

  it('links its stylesheet on public pages', async () => {
    const created = await app.inject({
      method: 'POST', url: `${API}/pages`, cookies: owner.cookies,
      payload: { title: 'Styled', slug: 'styled', published: true },
    });
    expect(created.statusCode, created.body).toBe(201);
    expect((await app.inject({ method: 'GET', url: '/styled' })).body).toContain('/pp-admin/api/plugin-assets/showcase/client.css');
  });

  it('tells what it registered', async () => {
    const [plugin] = (await get('/plugins')).json().data.plugins;
    expect(plugin).toMatchObject({ hasSettings: true, hasAdmin: true });
    expect(plugin.registered.blocks).toEqual(['showcase/note']);
    expect(plugin.registered.hooks).toContain('page.head');
  });

  it('gets a settings form from its schema', async () => {
    const { settings, controls } = (await get('/plugins/showcase/settings')).json().data;
    expect(settings).toMatchObject({ heading: 'Welcome', enabled: true, size: 3 });
    expect(controls.heading).toEqual({ label: 'Heading', hint: 'Shown on the first page', type: 'text' });
    expect(controls.enabled.type).toBe('switch');
    expect(controls.size).toMatchObject({ type: 'number', min: 1, max: 10, step: 1 });
    expect(controls.tone.options.map((o: { value: string }) => o.value)).toEqual(['calm', 'loud']);
    expect(controls.color.type).toBe('color');
    expect(controls.nested).toBeUndefined();
  });

  it('shows who uses a hook, how often and what failed', async () => {
    const hooks = (await get('/plugins/hooks')).json().data.hooks as Array<{ name: string; handlers: Array<{ owner: string; calls: number; priority: number }> }>;
    const head = hooks.find((hook) => hook.name === 'page.head')!;
    const handler = head.handlers.find((entry) => entry.owner === 'showcase')!;
    expect(handler.priority).toBe(10);
    expect(handler.calls).toBeGreaterThan(0);
  });
});

describe('the import map of the admin', () => {
  const html = fs.readFileSync(fileURLToPath(new URL('../../../admin/index.html', import.meta.url)), 'utf8');
  const map = /<script type="importmap">(.*?)<\/script>/s.exec(html)![1]!;

  it('is allowed by the security policy through its hash', () => {
    expect(ADMIN_IMPORT_MAP_HASH).toBe(`sha256-${createHash('sha256').update(map).digest('base64')}`);
    expect(adminContentSecurityPolicy()).toContain(`script-src 'self' '${ADMIN_IMPORT_MAP_HASH}'`);
  });

  it('points to files that exist', () => {
    for (const url of Object.values((JSON.parse(map) as { imports: Record<string, string> }).imports)) {
      const file = fileURLToPath(new URL(`../../../admin/public/${url.replace('/pp-admin/', '')}`, import.meta.url));
      expect(fs.existsSync(file), url).toBe(true);
    }
  });
});
