// The script manager: where and when scripts reach the public page, consent, trying a script, errors,
// history, permissions and server scripts

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { db } from '../lib/db.js';
import { env } from '../lib/env.js';
import { hooks } from '../lib/hooks.js';
import { pages, roles, scripts, users } from '../lib/schema.js';
import { loadServerScripts, ownerOf } from '../lib/server-scripts.js';
import { getLoaded } from '../lib/plugins/runtime.js';
import { createTestApp, loginAs, type TestSession } from './helpers.js';

let app: FastifyInstance;
let owner: TestSession;
let editor: TestSession;

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
const api = (session: TestSession | null, method: Method, url: string, payload?: object) =>
  app.inject({ method, url: `/pp-admin/api${url}`, payload, cookies: session?.cookies });

async function add(input: Record<string, unknown>, session: TestSession = owner): Promise<string> {
  const response = await api(session, 'POST', '/scripts', { name: 'Script', type: 'js', code: 'x()', enabled: true, ...input });
  expect(response.statusCode, response.body).toBe(201);
  return response.json().data.id as string;
}

async function publish(title: string, extra: Record<string, unknown> = {}): Promise<{ id: string; path: string }> {
  const slug = title.toLowerCase().replace(/ /g, '-');
  const content = {
    ROOT: { type: { resolvedName: 'Container' }, isCanvas: true, props: {}, displayName: 'Container', custom: {}, hidden: false, linkedNodes: {}, nodes: [] },
  };
  if (extra.type === 'post') {
    const created = await api(owner, 'POST', '/entries', { type: 'post', title, slug, published: true });
    expect(created.statusCode, created.body).toBeLessThan(300);
    return { id: created.json().data.entry.id, path: `/blog/${slug}` };
  }
  const response = await api(owner, 'POST', '/pages', { title, slug, contentJson: content, published: true, ...extra });
  expect(response.statusCode, response.body).toBeLessThan(300);
  return { id: response.json().data.page.id, path: `/${slug}` };
}

const visit = async (url: string, cookies: Record<string, string> = {}) => app.inject({ method: 'GET', url, cookies });
const html = async (url: string, cookies: Record<string, string> = {}) => (await visit(url, cookies)).body;

let page: { id: string; path: string };
let post: { id: string; path: string };

beforeAll(async () => {
  app = await createTestApp();
  owner = await loginAs(app, 'super_admin');
  editor = await loginAs(app, 'editor');
  page = await publish('About us');
  post = await publish('News one', { type: 'post' });
});

beforeEach(async () => {
  await db.delete(scripts);
});

afterAll(async () => { await app.close(); });

describe('permissions', () => {
  it('refuses every route to a user without code.write', async () => {
    const id = await add({});
    const routes: Array<[Method, string, object?]> = [
      ['GET', '/scripts'], ['GET', `/scripts/${id}`], ['POST', '/scripts', { name: 'a', type: 'js' }],
      ['PUT', `/scripts/${id}`, { name: 'a', type: 'js' }], ['PUT', `/scripts/${id}/enabled`, { enabled: false }],
      ['PUT', '/scripts/order', { ids: [id] }], ['DELETE', `/scripts/${id}`], ['GET', `/scripts/${id}/revisions`],
      ['POST', `/scripts/${id}/test`, { active: true }], ['DELETE', `/scripts/${id}/errors`],
    ];
    for (const [method, url, payload] of routes) {
      expect((await api(editor, method, url, payload)).statusCode, `${method} ${url}`).toBe(403);
      expect((await api(null, method, url, payload)).statusCode, `${method} ${url}`).toBe(401);
    }
  });

  it('keeps server scripts to super admins, and only when allowed', async () => {
    const coder = await loginAs(app, 'viewer');
    await db.insert(roles).values({ id: 'coder', name: 'Coder', permissions: { 'code.write': true } });
    await db.update(users).set({ roleId: 'coder' }).where(eq(users.id, coder.user.id));
    const server = { name: 'Server', type: 'server', code: 'pp.log.info("hi")' };

    env.ALLOW_SERVER_SCRIPTS = false;
    expect((await api(owner, 'POST', '/scripts', server)).statusCode).toBe(403);
    env.ALLOW_SERVER_SCRIPTS = true;
    expect((await api(coder, 'POST', '/scripts', server)).statusCode).toBe(403);
    const id = await add({ ...server, enabled: false });
    expect((await api(coder, 'PUT', `/scripts/${id}`, { name: 'x', type: 'js' })).statusCode).toBe(403);
    expect((await api(coder, 'PUT', `/scripts/${id}/enabled`, { enabled: true })).statusCode).toBe(403);
    expect((await api(coder, 'DELETE', `/scripts/${id}`)).statusCode).toBe(403);
    expect((await api(coder, 'GET', `/scripts/${id}/revisions`)).statusCode).toBe(403);
    expect((await api(coder, 'GET', `/scripts/${id}`)).json().data.script.code).toBe('');

    const broken = await api(owner, 'POST', '/scripts', { ...server, code: 'const = ;' });
    expect(broken.statusCode).toBe(400);
    expect(broken.json().error).toMatch(/syntax/i);
    env.ALLOW_SERVER_SCRIPTS = false;
  });

  it('refuses unknown fields and unsafe addresses', async () => {
    for (const extra of [{ evil: 1 }, { src: 'javascript:alert(1)' }, { src: 'http://example.com/a.js' }, { src: '//example.com/a.js' }]) {
      expect((await api(owner, 'POST', '/scripts', { name: 'a', type: 'js', ...extra })).statusCode).toBe(400);
    }
  });
});

describe('what reaches the public page', () => {
  it('puts scripts at their place, in their order', async () => {
    const second = await add({ name: 'Second', code: 'second()' });
    const first = await add({ name: 'First', code: 'first()' });
    await add({ name: 'Start', code: 'start()', position: 'body_start' });
    await add({ name: 'End', code: '<div>end</div>', type: 'html', position: 'body_end' });
    await add({ name: 'Off', code: 'off()', enabled: false });
    await add({ name: 'Style', type: 'css', code: 'body{color:red}' });
    const list = (await api(owner, 'GET', '/scripts')).json().data.scripts as Array<{ id: string }>;
    const order = [first, second, ...list.map((s) => s.id).filter((id) => id !== first && id !== second)];
    expect((await api(owner, 'PUT', '/scripts/order', { ids: order })).statusCode).toBe(200);
    expect((await api(owner, 'PUT', '/scripts/order', { ids: [first] })).statusCode).toBe(400);

    const body = await html(page.path);
    const head = body.slice(0, body.indexOf('</head>'));
    expect(head).toContain('<script>first()\n//# sourceURL=pagepress/first.js</script>');
    expect(head.indexOf('first()')).toBeLessThan(head.indexOf('second()'));
    expect(head).toContain('<style>body{color:red}</style>');
    expect(body.indexOf('start()')).toBeGreaterThan(body.indexOf('<body'));
    expect(body.indexOf('start()')).toBeLessThan(body.indexOf('<main>'));
    expect(body.indexOf('<div>end</div>')).toBeGreaterThan(body.indexOf('</main>'));
    expect(body).not.toContain('off()');
  });

  it('serves long and deferred code as a file with its hash in the name', async () => {
    const long = `window.big = "${'a'.repeat(3000)}";`;
    const id = await add({ name: 'Big', code: long, loading: 'defer' });
    await add({ name: 'Sheet', type: 'css', code: `body{}/*${'b'.repeat(3000)}*/` });
    await add({ name: 'Mod', code: 'export {}', loading: 'module' });
    await add({ name: 'Out', code: '', src: 'https://cdn.example.com/a.js', loading: 'async' });

    const body = await html(page.path);
    const url = new RegExp(`/pp-scripts/${id}\\.[0-9a-f]{16}\\.js`).exec(body)![0];
    expect(body).toContain(`<script src="${url}" defer></script>`);
    expect(body).toMatch(/<link rel="stylesheet" href="\/pp-scripts\/[\w-]+\.[0-9a-f]{16}\.css">/);
    expect(body).toContain('<script type="module">export {}');
    expect(body).toContain('<script src="https://cdn.example.com/a.js" async></script>');

    const file = await visit(url);
    expect(file.body).toBe(`${long}\n//# sourceURL=pagepress/big.js`);
    expect(file.headers['cache-control']).toContain('immutable');
    expect((await visit(url.replace(/\.[0-9a-f]{16}\./, `.${'0'.repeat(16)}.`))).statusCode).toBe(404);
    await api(owner, 'PUT', `/scripts/${id}/enabled`, { enabled: false });
    expect((await visit(url)).statusCode).toBe(404);
  });

  it('follows the conditions', async () => {
    const created = await api(owner, 'POST', '/templates', { title: 'Special header', templateType: 'custom' });
    const header = { id: created.json().data.template.id as string };
    const special = await publish('With header');
    await db.update(pages).set({ headerTemplateId: header.id }).where(eq(pages.id, special.id));
    await add({ name: 'P', code: 'onePage()', conditions: { scope: 'pages', pages: [page.id] } });
    await add({ name: 'T', code: 'onePostType()', conditions: { scope: 'types', types: ['post'] } });
    await add({ name: 'H', code: 'oneTemplate()', conditions: { scope: 'templates', templates: [header.id] } });
    await add({ name: 'I', code: 'onlyMembers()', conditions: { login: 'logged_in' } });
    await add({ name: 'O', code: 'onlyGuests()', conditions: { login: 'logged_out' } });

    const about = await visit(page.path);
    expect(about.body).toContain('onePage()');
    expect(about.body).toContain('onlyGuests()');
    for (const absent of ['onePostType()', 'oneTemplate()', 'onlyMembers()']) expect(about.body).not.toContain(absent);
    expect(about.headers['cache-control']).toBe('private, no-store');
    expect(await html(post.path)).toContain('onePostType()');
    expect(await html(post.path)).not.toContain('onePage()');
    expect(await html(special.path)).toContain('oneTemplate()');

    const member = await html(page.path, editor.cookies);
    expect(member).toContain('onlyMembers()');
    expect(member).not.toContain('onlyGuests()');
  });

  it('adds a script of a consent category only after consent', async () => {
    await add({ name: 'Ads', code: 'marketing()', consentCategory: 'marketing' });
    await add({ name: 'Count', code: 'statistics()', consentCategory: 'statistics' });
    await add({ name: 'Need', code: 'needed()', consentCategory: 'necessary' });

    const before = await html(page.path);
    expect(before).toContain('needed()');
    expect(before).not.toContain('marketing()');
    expect(before).not.toContain('statistics()');
    expect(await html(page.path, { pp_consent: 'none' })).not.toContain('marketing()');

    const after = await html(page.path, { pp_consent: 'marketing' });
    expect(after).toContain('marketing()');
    expect(after).not.toContain('statistics()');
  });

  it('writes the consent banner with the texts of the settings', async () => {
    await api(owner, 'PUT', '/settings', { consentTitle: 'Cookies <b>', consentPolicyUrl: '/privacy' });
    const node = (type: string, extra: object) => ({
      type: { resolvedName: type }, props: {}, displayName: type, custom: {}, hidden: false, linkedNodes: {}, nodes: [], ...extra,
    });
    const content = { ROOT: node('Container', { isCanvas: true, nodes: ['b'] }), b: node('ConsentBanner', { parent: 'ROOT' }) };
    const withBanner = await publish('Banner page', { contentJson: content });
    const body = await html(withBanner.path);
    expect(body).toContain('Cookies &lt;b&gt;');
    expect(body).toContain('href="/privacy"');
    expect(body).toContain('data-pp-consent=""');
    expect(body).toContain("var NAME='pp_consent'");
  });

  it('runs a switched-off script only for the user who tries it', async () => {
    const id = await add({ name: 'Draft', code: 'draft()', enabled: false, consentCategory: 'marketing' });
    const started = await api(owner, 'POST', `/scripts/${id}/test`, { active: true });
    const test = { pp_script_test: id };
    expect(started.cookies.find((c) => c.name === 'pp_script_test')?.value).toBe(id);

    expect(await html(page.path, { ...owner.cookies, ...test })).toContain('draft()');
    expect(await html(page.path, owner.cookies)).not.toContain('draft()');
    // The cookie alone, or a user without code.write, gets nothing
    expect(await html(page.path, test)).not.toContain('draft()');
    expect(await html(page.path, { ...editor.cookies, ...test })).not.toContain('draft()');
  });

  it('runs nothing in safe mode', async () => {
    await add({ name: 'S', code: 'safe()' });
    env.PAGEPRESS_SAFE_MODE = true;
    try {
      expect(await html(page.path)).not.toContain('safe()');
      expect((await api(editor, 'GET', '/health')).json().data.safeMode).toBe(true);
    } finally {
      env.PAGEPRESS_SAFE_MODE = false;
    }
  });
});

describe('errors and history', () => {
  it('keeps the errors reported by logged-in users', async () => {
    const id = await add({ name: 'Broken', code: 'boom()' });
    const report = { scriptId: id, message: 'boom is not defined', line: 1, page: page.path };
    expect((await api(null, 'POST', '/script-errors', report)).statusCode).toBe(401);
    expect((await api(editor, 'POST', '/script-errors', report)).statusCode).toBe(200);
    await api(editor, 'POST', '/script-errors', report);
    expect((await api(editor, 'POST', '/script-errors', { ...report, extra: 1 })).statusCode).toBe(400);

    const data = (await api(owner, 'GET', `/scripts/${id}`)).json().data;
    expect(data.errors).toHaveLength(1);
    expect(data.script.lastError).toMatchObject({ line: 1, page: page.path });
    // Only pages of logged-in users report
    expect(await html(page.path)).not.toContain('script-errors');
    expect(await html(page.path, editor.cookies)).toContain('"pagepress/broken.js":"' + id);
  });

  it('keeps every saved state and writes the log', async () => {
    const id = await add({ name: 'V', code: 'one()' });
    const saved = await api(owner, 'PUT', `/scripts/${id}`, { name: 'V', type: 'js', code: 'two()', enabled: true });
    expect(saved.statusCode, saved.body).toBe(200);
    const revisions = (await api(owner, 'GET', `/scripts/${id}/revisions`)).json().data.revisions as Array<{ data: { code: string }; author: string }>;
    expect(revisions.map((r) => r.data.code)).toEqual(['two()', 'one()']);
    expect(revisions[0]!.author).toBe(owner.user.username);
    const log = (await api(owner, 'GET', '/activity-logs?action=script.update')).json().data.logs as Array<{ entityId: string }>;
    expect(log.map((entry) => entry.entityId)).toContain(id);
    expect((await api(owner, 'DELETE', `/scripts/${id}`)).statusCode).toBe(200);
  });
});

describe('server scripts', () => {
  beforeEach(() => { env.ALLOW_SERVER_SCRIPTS = true; });
  afterAll(() => { env.ALLOW_SERVER_SCRIPTS = false; });

  it('runs TypeScript with the pp object, and switches off a script that fails to start', async () => {
    const good = await add({
      name: 'Head', type: 'server',
      code: `const mark: string = 'from-server';\npp.filters.on('page.head', (value: string) => value + '<meta name="' + mark + '">');`,
    });
    const bad = await add({ name: 'Bad', type: 'server', code: `throw new Error('cannot start');` });
    await loadServerScripts();

    expect(await html(page.path)).toContain('<meta name="from-server">');
    const found = (await api(owner, 'GET', `/scripts/${bad}`)).json().data.script;
    expect(found.enabled).toBe(false);
    expect(found.lastError.message).toContain('cannot start');
    expect((await api(owner, 'GET', `/scripts/${good}`)).json().data.script.enabled).toBe(true);
    hooks.removeOwner(ownerOf(good));
  });

  it('switches off a script that keeps failing', async () => {
    const id = await add({ name: 'Flaky', type: 'server', code: `pp.filters.on('page.head', () => { throw new Error('always'); });` });
    await loadServerScripts();
    for (let i = 0; i < 12; i++) await visit(page.path);
    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(getLoaded(ownerOf(id))).toBeUndefined();
    const found = (await api(owner, 'GET', `/scripts/${id}`)).json().data.script;
    expect(found.enabled).toBe(false);
  });
});
