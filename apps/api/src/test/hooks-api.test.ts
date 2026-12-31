// The hooks of the server: guards on saving and uploading, actions with their log entries, and the renderer

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { HookAbort, type ActionName } from '@pagepress/plugin-sdk';
import { createTestApp, createUser, loginAs, logIn, TEST_PASSWORD, type TestSession } from './helpers.js';
import { db } from '../lib/db.js';
import { activityLogs, pages } from '../lib/schema.js';
import { hooks } from '../lib/hooks.js';
import { renderContentJSON } from '../lib/renderer.js';

const API = '/pp-admin/api';
const TEST = { owner: 'test' };

const heading = (text: string) => ({
  ROOT: { type: { resolvedName: 'Container' }, isCanvas: true, props: {}, nodes: ['head'], linkedNodes: {} },
  head: { type: { resolvedName: 'Heading' }, props: { text, htmlContent: text, level: 2 }, nodes: [], linkedNodes: {}, parent: 'ROOT' },
});

let app: FastifyInstance;
let owner: TestSession;
let count = 0;

beforeAll(async () => {
  app = await createTestApp();
  owner = await loginAs(app, 'super_admin');
});
afterAll(async () => { await app.close(); });
afterEach(() => { hooks.removeOwner('test'); });

const request = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) =>
  app.inject({ method, url, cookies: owner.cookies, ...(payload ? { payload } : {}) });

async function createPage(published = false, content = heading('Start')) {
  const slug = `hooks-${++count}`;
  const response = await request('POST', `${API}/pages`, { title: slug, slug, contentJson: content, published });
  expect(response.statusCode).toBe(201);
  return { id: response.json().data.page.id as string, slug };
}

const actionsOf = async (entityId: string) =>
  (await db.select().from(activityLogs).where(eq(activityLogs.entityId, entityId))).map((entry) => entry.action);

/** The names of the actions that are emitted from now on */
function record(...names: ActionName[]): string[] {
  const seen: string[] = [];
  for (const name of names) hooks.actions.on(name, () => { seen.push(name); }, TEST);
  return seen;
}

describe('guard page.beforeSave', () => {
  it('stops a draft save with its reason, and stores nothing', async () => {
    const { id } = await createPage();
    hooks.filters.on('page.beforeSave', () => { throw new HookAbort('No saving on Sundays'); }, TEST);
    const saved = record('page.saved');

    const response = await request('PUT', `${API}/pages/${id}/draft`, { contentJson: heading('New'), baseVersion: 1 });

    expect(response.statusCode).toBe(422);
    expect(response.json()).toEqual({ success: false, error: 'No saving on Sundays' });
    const [row] = await db.select().from(pages).where(eq(pages.id, id));
    expect(row!.draftJson).toBeNull();
    expect(row!.version).toBe(1);
    expect(saved).toEqual([]);
  });

  it('can change what is stored, and page.saved sees it', async () => {
    const { id } = await createPage();
    hooks.filters.on('page.beforeSave', (value) => ({ ...value, contentJson: heading('Changed by a hook') }), TEST);
    const texts: unknown[] = [];
    hooks.actions.on('page.saved', ({ reason }) => { texts.push(reason); }, TEST);

    const response = await request('PUT', `${API}/pages/${id}/draft`, { contentJson: heading('New'), baseVersion: 1 });

    expect(response.statusCode).toBe(200);
    const [row] = await db.select().from(pages).where(eq(pages.id, id));
    expect(JSON.stringify(row!.draftJson)).toContain('Changed by a hook');
    expect(texts).toEqual(['draft']);
  });

  it('also guards creating, renaming and duplicating', async () => {
    const { id } = await createPage();
    hooks.filters.on('page.beforeSave', (value, ctx) => {
      if (ctx.reason !== 'draft') throw new HookAbort(`no ${ctx.reason}`);
      return value;
    }, TEST);

    expect((await request('POST', `${API}/pages`, { title: 'Refused' })).json().error).toBe('no create');
    expect((await request('PUT', `${API}/pages/${id}`, { title: 'Other' })).json().error).toBe('no update');
    expect((await request('POST', `${API}/pages/${id}/duplicate`)).json().error).toBe('no duplicate');
    expect(await db.$count(pages, eq(pages.title, 'Refused'))).toBe(0);
  });
});

describe('actions and the activity log', () => {
  it('emits and logs publishing, taking offline and deleting', async () => {
    const { id } = await createPage();
    const seen = record('page.published', 'page.unpublished', 'page.deleted');

    await request('POST', `${API}/pages/${id}/publish`, {});
    await request('POST', `${API}/pages/${id}/unpublish`, {});
    await request('DELETE', `${API}/pages/${id}`);

    expect(seen).toEqual(['page.published', 'page.unpublished', 'page.deleted']);
    expect(await actionsOf(id)).toEqual(expect.arrayContaining(['page.publish', 'page.unpublish', 'page.delete']));
  });

  it('keeps the main action when a handler fails', async () => {
    const { id } = await createPage();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    hooks.actions.on('page.published', () => { throw new Error('broken'); }, TEST);

    expect((await request('POST', `${API}/pages/${id}/publish`, {})).statusCode).toBe(200);
    expect(await actionsOf(id)).toContain('page.publish');
    error.mockRestore();
  });

  it('emits and logs accounts, logins, settings and the theme', async () => {
    const seen = record('user.created', 'user.login', 'user.deleted', 'settings.updated', 'theme.updated');
    const user = await createUser('editor');
    await logIn(app, user);
    const created = await request('POST', `${API}/users`, {
      username: 'hooked', email: 'hooked@example.test', password: TEST_PASSWORD, role: 'viewer',
    });
    const createdId = created.json().data.user.id as string;
    await request('DELETE', `${API}/users/${createdId}`);
    await request('PUT', `${API}/settings`, { siteTitle: 'Hooked site' });
    await request('DELETE', `${API}/settings/siteTitle`);
    expect((await request('PUT', `${API}/theme`, { spacing: {} })).statusCode).toBe(200);

    expect(seen).toEqual(['user.login', 'user.created', 'user.deleted', 'settings.updated', 'settings.updated', 'theme.updated']);
    expect(await actionsOf(user.id)).toContain('user.login');
    expect(await actionsOf(createdId)).toEqual(expect.arrayContaining(['user.create', 'user.delete']));
    const all = (await db.select().from(activityLogs)).map((entry) => entry.action);
    expect(all).toEqual(expect.arrayContaining(['settings.update', 'settings.reset', 'theme_updated']));
  });

  it('guards an upload, then emits and logs upload and deletion', async () => {
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const upload = () => app.inject({
      method: 'POST', url: `${API}/media`, cookies: owner.cookies,
      headers: { 'content-type': 'multipart/form-data; boundary=b' },
      payload: Buffer.concat([
        Buffer.from('--b\r\nContent-Disposition: form-data; name="file"; filename="dot.png"\r\nContent-Type: image/png\r\n\r\n'),
        png, Buffer.from('\r\n--b--\r\n'),
      ]),
    });

    const off = hooks.filters.on('media.beforeUpload', () => { throw new HookAbort('No pictures today'); }, TEST);
    const refused = await upload();
    expect(refused.statusCode).toBe(422);
    expect(refused.json().error).toBe('No pictures today');
    off();

    hooks.filters.on('media.beforeUpload', (value) => ({ ...value, originalName: 'renamed.png' }), TEST);
    const seen = record('media.uploaded', 'media.deleted');
    const stored = await upload();
    expect(stored.statusCode).toBe(201);
    const { id, originalName } = stored.json().data.media;
    expect(originalName).toBe('renamed.png');
    await request('DELETE', `${API}/media/${id}`);

    expect(seen).toEqual(['media.uploaded', 'media.deleted']);
    expect(await actionsOf(id)).toEqual(expect.arrayContaining(['media.upload', 'media.delete']));
  });
});

describe('the public site', () => {
  it('lets filters add to the document and change elements', async () => {
    const { slug } = await createPage(true);
    hooks.filters.on('page.head', (html) => `${html}<meta name="by" content="hook">`, TEST);
    hooks.filters.on('page.bodyStart', (html) => `${html}<!--start-->`, TEST);
    hooks.filters.on('page.bodyEnd', (html, ctx) => `${html}<!--end of ${ctx.page?.slug}-->`, TEST);
    hooks.filters.on('page.html', (html) => `${html}\n<!--whole-->`, TEST);
    hooks.filters.on('block.props', (props, ctx) => (ctx.type === 'Heading' ? { ...props, htmlContent: 'From props', text: 'From props' } : props), TEST);
    hooks.filters.on('block.html', (html, ctx) => (ctx.type === 'Heading' ? `<div class="wrapped">${html}</div>` : html), TEST);

    const { body } = await app.inject({ method: 'GET', url: `/${slug}` });

    expect(body).toContain('<meta name="by" content="hook">\n</head>');
    expect(body).toMatch(/<body>\n\s*<!--start-->/);
    expect(body).toContain(`<!--end of ${slug}-->\n</body>`);
    expect(body).toContain('<!--whole-->');
    expect(body).toMatch(/<div class="wrapped"><h2[^>]*>From props<\/h2><\/div>/);
  });

  it('lets route.request answer instead of a page', async () => {
    const { slug } = await createPage(true);
    hooks.filters.on('route.request', (decision, { path, viewer }) => (
      path === `/${slug}` && !viewer ? { type: 'redirect', status: 302, location: '/members' } : decision
    ), TEST);

    const visitor = await app.inject({ method: 'GET', url: `/${slug}` });
    expect(visitor.statusCode).toBe(302);
    expect(visitor.headers.location).toBe('/members');
    expect(visitor.headers['cache-control']).toBe('private, no-store');
    expect((await request('GET', `/${slug}`)).statusCode).toBe(200);

    hooks.removeOwner('test');
    hooks.filters.on('route.request', () => ({ type: 'respond', status: 403, html: '<p>Members only</p>' }), TEST);
    const refused = await app.inject({ method: 'GET', url: `/${slug}` });
    expect([refused.statusCode, refused.body]).toEqual([403, '<p>Members only</p>']);
  });

  it('lets sitemap.entries change the sitemap', async () => {
    await request('PUT', `${API}/settings`, { siteUrl: 'https://example.test', allowIndexing: true });
    hooks.filters.on('sitemap.entries', (entries) => [...entries, { loc: 'https://example.test/shop?a=1&b=2' }], TEST);

    const { body } = await app.inject({ method: 'GET', url: '/sitemap.xml' });

    expect(body).toContain('<loc>https://example.test/shop?a=1&amp;b=2</loc>\n  </url>');
  });

  it('is not measurably slower without registered hooks', () => {
    const nodes = Array.from({ length: 300 }, (_, index) => `h${index}`);
    const content = {
      ROOT: { type: { resolvedName: 'Container' }, isCanvas: true, props: {}, nodes, linkedNodes: {} },
      ...Object.fromEntries(nodes.map((id) => [id, { type: { resolvedName: 'Heading' }, props: { text: id, level: 2 }, nodes: [] }])),
    };
    const best = () => Math.min(...Array.from({ length: 7 }, () => {
      const start = performance.now();
      renderContentJSON(content);
      return performance.now() - start;
    }));
    best(); // warm up
    const without = best();
    const applied = vi.spyOn(hooks.filters, 'applySync');
    renderContentJSON(content);
    // Block filters are not even asked when nobody registered one
    expect(applied).not.toHaveBeenCalled();
    applied.mockRestore();

    hooks.filters.on('block.props', (props) => props, TEST);
    hooks.filters.on('block.html', (html) => html, TEST);
    // Even with one handler on each, rendering stays in the same range
    expect(without).toBeLessThan(best() * 1.5 + 5);
  });
});
