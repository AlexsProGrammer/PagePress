import { beforeAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { createTestApp, loginAs, type TestSession } from './helpers.js';
import { db } from '../lib/db.js';
import { apiKeys, users } from '../lib/schema.js';

let app: FastifyInstance;
let admin: TestSession;

beforeAll(async () => {
  app = await createTestApp();
  admin = await loginAs(app, 'super_admin');
});

async function makeKey(permissions: string[], extra: Record<string, unknown> = {}, session = admin) {
  return app.inject({ method: 'POST', url: '/pp-admin/api/api-keys', cookies: session.cookies, payload: { name: 'test', permissions, ...extra } });
}
const keyFor = async (permissions: string[], extra: Record<string, unknown> = {}): Promise<string> =>
  (await makeKey(permissions, extra)).json().data.key;

const call = (key: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) =>
  app.inject({ method, url: `/api/v1${url}`, headers: { authorization: `Bearer ${key}` }, ...(payload && { payload }) });

describe('API keys', () => {
  it('shows the key once and stores only its hash', async () => {
    const key = await keyFor(['pages.read']);
    expect(key).toMatch(/^pp_.{40,}$/);
    const rows = await db.select().from(apiKeys);
    expect(JSON.stringify(rows)).not.toContain(key);
    const list = await app.inject({ url: '/pp-admin/api/api-keys', cookies: admin.cookies });
    expect(list.body).not.toContain(key);
  });

  it('refuses areas that keys never get, and users without api.manage', async () => {
    for (const permission of ['users.create', 'code.write', 'api.manage', 'settings.update', 'site.transfer']) {
      expect((await makeKey([permission])).statusCode).toBe(403);
    }
    expect((await makeKey(['pages.read'], {}, await loginAs(app, 'editor'))).statusCode).toBe(403);
  });

  it('a key with read rights cannot write', async () => {
    const key = await keyFor(['pages.read', 'content.post.read', 'media.read', 'forms.read', 'members.read']);
    const writes = [
      call(key, 'POST', '/pages', { title: 'x' }),
      call(key, 'PUT', '/pages/abc', { title: 'x' }),
      call(key, 'DELETE', '/pages/abc'),
      call(key, 'POST', '/pages/abc/publish', {}),
      call(key, 'POST', '/entries/post', { title: 'x' }),
      call(key, 'DELETE', '/entries/post/abc'),
      call(key, 'DELETE', '/media/abc'),
      call(key, 'DELETE', '/forms/submissions/abc'),
    ];
    for (const response of await Promise.all(writes)) {
      expect(response.statusCode, response.body).toBe(403);
      expect(response.json().error.code).toBe('forbidden');
    }
    expect((await call(key, 'GET', '/pages')).statusCode).toBe(200);
  });

  it('ignores session cookies, wrong keys and ended keys', async () => {
    expect((await app.inject({ url: '/api/v1/pages', cookies: admin.cookies })).statusCode).toBe(401);
    expect((await call('pp_wrong', 'GET', '/pages')).statusCode).toBe(401);
    const key = await keyFor(['pages.read'], { expiresAt: new Date(Date.now() + 60_000).toISOString() });
    expect((await call(key, 'GET', '/pages')).statusCode).toBe(200);
    await db.update(apiKeys).set({ expiresAt: new Date(Date.now() - 1000) });
    expect((await call(key, 'GET', '/pages')).statusCode).toBe(401);
    await db.delete(apiKeys);
  });

  it('a key loses what its creator loses, and limits requests', async () => {
    const other = await loginAs(app, 'admin');
    const key = (await makeKey(['pages.read'], { rateLimit: 2 }, other)).json().data.key;
    expect((await call(key, 'GET', '/pages')).statusCode).toBe(200);
    await db.update(users).set({ role: 'viewer' }).where(eq(users.id, other.user.id));
    expect((await call(key, 'GET', '/pages')).statusCode).toBe(200);
    const limited = await call(key, 'GET', '/pages');
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBeDefined();
  });
});

describe('public API', () => {
  it('creates, pages through, selects fields and keeps drafts from readers', async () => {
    const writer = await keyFor(['content.post.read', 'content.post.create', 'content.post.update', 'content.post.publish', 'content.post.delete', 'pages.read', 'pages.create', 'pages.update', 'pages.publish', 'pages.delete']);
    for (let i = 1; i <= 5; i++) {
      const created = await call(writer, 'POST', '/entries/post', { title: `Post ${i}`, published: true });
      expect(created.statusCode, created.body).toBe(201);
    }
    const seen: string[] = [];
    let cursor = '';
    do {
      const page = (await call(writer, 'GET', `/entries/post?limit=2&sort=title&order=asc&fields=title${cursor && `&cursor=${cursor}`}`)).json();
      seen.push(...page.data.map((item: { title: string }) => item.title));
      expect(Object.keys(page.data[0])).toEqual(['id', 'title']);
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen).toEqual(['Post 1', 'Post 2', 'Post 3', 'Post 4', 'Post 5']);

    const page = (await call(writer, 'POST', '/pages', { title: 'Api page', slug: 'api-page', published: true })).json().data;
    const draft = { ROOT: { type: { resolvedName: 'Container' }, props: {}, nodes: [] } };
    expect((await call(writer, 'PUT', `/pages/${page.id}`, { contentJson: draft })).statusCode).toBe(200);
    const reader = await keyFor(['pages.read']);
    expect((await call(reader, 'GET', `/pages/${page.id}`)).json().data).not.toHaveProperty('draftJson');
    expect((await call(writer, 'DELETE', `/pages/${page.id}`)).statusCode).toBe(200);
  });

  it('refuses custom code, bad input and bad cursors with one error format', async () => {
    const key = await keyFor(['pages.read', 'pages.create']);
    const code = { ROOT: { type: { resolvedName: 'Container' }, props: {}, nodes: ['a'] }, a: { type: { resolvedName: 'HTMLBlock' }, props: { javascript: 'alert(1)' }, parent: 'ROOT', nodes: [] } };
    const refused = await call(key, 'POST', '/pages', { title: 'x', contentJson: code });
    expect(refused.statusCode).toBe(403);
    expect((await call(key, 'POST', '/pages', { title: 'x', isHomepage: true })).json().error.code).toBe('bad_request');
    expect((await call(key, 'GET', '/pages?cursor=nonsense')).statusCode).toBe(400);
    expect((await call(key, 'GET', '/nothing')).json().error.code).toBe('not_found');
    expect((await call(key, 'GET', '/members')).statusCode).toBe(403);
  });

  it('uploads a file', async () => {
    const key = await keyFor(['media.read', 'media.create', 'media.delete']);
    const boundary = 'b';
    const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#336699' } }).png().toBuffer();
    const response = await app.inject({
      method: 'POST', url: '/api/v1/media', headers: { authorization: `Bearer ${key}`, 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\n\r\n`), png, Buffer.from(`\r\n--${boundary}--\r\n`)]),
    });
    expect(response.statusCode, response.body).toBe(201);
    const { id } = response.json().data;
    expect((await call(key, 'DELETE', `/media/${id}`)).statusCode).toBe(200);
  });

  it('describes itself', async () => {
    const file = (await app.inject({ url: '/api/v1/openapi.json' })).json();
    expect(file.paths['/entries/{type}'].post.requestBody.content['application/json'].schema.properties.title).toBeDefined();
    const docs = await app.inject({ url: '/api/v1/docs' });
    expect(docs.headers['content-type']).toContain('text/html');
    expect(docs.body).toContain('/api/v1/pages');
  });
});
