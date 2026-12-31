import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { inArray, eq } from 'drizzle-orm';
import { TRASH_DAYS } from '@pagepress/types';
import { db } from '../lib/db.js';
import { pages } from '../lib/schema.js';
import { purgeExpiredTrash } from '../lib/trash.js';
import { createTestApp, loginAs, type TestSession } from './helpers.js';

describe('trash and bulk actions', () => {
  let app: FastifyInstance;
  let admin: TestSession;

  beforeAll(async () => {
    app = await createTestApp();
    admin = await loginAs(app, 'admin');
  });
  afterAll(async () => {
    await app.close();
  });

  const call = (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) =>
    app.inject({ method, url: `/pp-admin/api${url}`, cookies: admin.cookies, ...(payload ? { payload } : {}) });

  async function create(body: object): Promise<{ id: string; path: string; slug: string }> {
    const response = await call('POST', '/pages', body);
    expect(response.statusCode).toBe(201);
    return response.json().data.page;
  }
  const stored = async (id: string) => (await db.select().from(pages).where(eq(pages.id, id)))[0];
  const refs = (ids: string[]) => ({ items: ids.map((id) => ({ id, kind: 'page' })) });

  it('deletes ten pages and brings all back with the same addresses', async () => {
    const parent = await create({ title: 'Parent', published: true });
    const made = [parent];
    for (let i = 0; i < 9; i++) made.push(await create({ title: `Child ${i}`, parentId: parent.id, published: true }));
    const ids = made.map((page) => page.id);
    const before = await db.select({ id: pages.id, path: pages.path, published: pages.published }).from(pages).where(inArray(pages.id, ids));

    const removed = await call('POST', '/pages/bulk', { action: 'delete', ids });
    expect(removed.json().data.failed).toEqual([]);
    expect((await app.inject({ method: 'GET', url: '/parent' })).statusCode).toBe(404);
    expect((await call('GET', '/pages?limit=100')).body).not.toContain('Child 1');
    expect((await call('GET', `/pages/${parent.id}`)).statusCode).toBe(404);

    expect((await call('POST', '/trash/restore', refs(ids))).statusCode).toBe(200);
    const after = await db.select({ id: pages.id, path: pages.path, published: pages.published }).from(pages).where(inArray(pages.id, ids));
    expect(after).toEqual(before);
    expect((await app.inject({ method: 'GET', url: '/parent' })).statusCode).toBe(200);
  });

  it('frees the address, and asks for a new one when it is taken', async () => {
    const first = await create({ title: 'About', published: true });
    expect((await call('DELETE', `/pages/${first.id}`)).statusCode).toBe(200);
    const second = await create({ title: 'About', published: true });
    expect(second.path).toBe('/about');

    const refused = await call('POST', '/trash/restore', refs([first.id]));
    expect(refused.statusCode).toBe(409);
    const [taken] = refused.json().details.taken;
    expect(taken).toMatchObject({ id: first.id, slug: 'about' });

    const done = await call('POST', '/trash/restore', { items: [{ id: first.id, kind: 'page', slug: taken.suggestion }] });
    expect(done.statusCode).toBe(200);
    expect((await stored(first.id))?.path).toBe(`/${taken.suggestion}`);
  });

  it('keeps a page with sub-pages and the homepage', async () => {
    const parent = await create({ title: 'Services' });
    await create({ title: 'Design', parentId: parent.id });
    const home = await create({ title: 'Start', published: true, isHomepage: true });
    const response = await call('POST', '/pages/bulk', { action: 'delete', ids: [parent.id, home.id] });
    expect(response.json().data.done).toEqual([]);
    expect(response.json().data.failed).toHaveLength(2);
  });

  it('needs a replacement for a template in use', async () => {
    const template = async (title: string, templateType: string) =>
      (await call('POST', '/templates', { title, templateType, published: true })).json().data.template as { id: string };
    const header = await template('Header', 'header');
    const other = await template('New header', 'custom');

    expect((await call('DELETE', `/templates/${header.id}`)).statusCode).toBe(409);
    expect((await call('DELETE', `/templates/${header.id}?replacementId=${other.id}`)).statusCode).toBe(200);
    expect((await stored(other.id))?.templateType).toBe('header');

    // The type is taken now, so the old one comes back as a custom template
    expect((await call('POST', '/trash/restore', { items: [{ id: header.id, kind: 'template' }] })).statusCode).toBe(200);
    expect((await stored(header.id))?.templateType).toBe('custom');
  });

  it('deletes for good after 30 days, and by hand', async () => {
    const old = await create({ title: 'Old' });
    const recent = await create({ title: 'Recent' });
    await call('POST', '/pages/bulk', { action: 'delete', ids: [old.id, recent.id] });
    await db.update(pages).set({ deletedAt: new Date(Date.now() - (TRASH_DAYS + 1) * 86_400_000) }).where(eq(pages.id, old.id));

    expect(await purgeExpiredTrash()).toBe(1);
    expect(await stored(old.id)).toBeUndefined();
    expect(await stored(recent.id)).toBeDefined();

    expect((await call('POST', '/trash/purge', refs([recent.id]))).statusCode).toBe(200);
    expect(await stored(recent.id)).toBeUndefined();
  });

  it('publishes, takes offline and changes the author of several pages', async () => {
    const ids = [(await create({ title: 'One' })).id, (await create({ title: 'Two' })).id];
    await call('POST', '/pages/bulk', { action: 'publish', ids });
    expect((await stored(ids[1]!))?.published).toBe(true);
    await call('POST', '/pages/bulk', { action: 'unpublish', ids });
    expect((await stored(ids[1]!))?.published).toBe(false);
    const author = await loginAs(app, 'editor');
    await call('POST', '/pages/bulk', { action: 'author', ids, authorId: author.user.id });
    expect((await stored(ids[0]!))?.authorId).toBe(author.user.id);
  });

  it('gives an open invite a new link, and the old one stops working', async () => {
    const invite = (await call('POST', '/invites', { expiresInHours: 24 })).json().data.invite;
    const next = (await call('POST', `/invites/${invite.id}/link`)).json().data.token;
    expect((await call('GET', `/invites/validate/${invite.token}`)).statusCode).toBe(404);
    expect((await call('GET', `/invites/validate/${next}`)).statusCode).toBe(200);
  });
});
