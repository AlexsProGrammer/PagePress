// First route tests: setup, login, create page, read the public page.
// The tests build on each other and share one database.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq, like } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createTestApp, loginAs, TEST_PASSWORD } from './helpers.js';
import { db } from '../lib/db.js';
import { invites, pages, siteSettings, users } from '../lib/schema.js';
import { SESSION_COOKIE_NAME } from '../middleware/auth.js';
import { getSetupToken } from '../lib/setup-token.js';
import { hashToken } from '../lib/tokens.js';

const owner = { username: 'owner', email: 'owner@example.test', password: TEST_PASSWORD };

describe('routes', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('makes the first registered user a super admin', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/pp-admin/api/auth/register',
      payload: { ...owner, siteName: 'Test Site', setupToken: getSetupToken() },
    });

    expect(response.statusCode).toBe(201);
    expect(response.json().data.user.role).toBe('super_admin');
  });

  it('closes registration after setup', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/pp-admin/api/auth/register',
      payload: { username: 'second', email: 'second@example.test', password: TEST_PASSWORD },
    });

    expect(response.statusCode).toBe(403);
  });

  it('logs in with username or email and rejects a wrong password', async () => {
    const login = (identifier: string, password: string) =>
      app.inject({ method: 'POST', url: '/pp-admin/api/auth/login', payload: { identifier, password } });

    for (const identifier of [owner.username, owner.email]) {
      const response = await login(identifier, owner.password);
      expect(response.statusCode).toBe(200);
      expect(response.cookies.map((c) => c.name)).toContain(SESSION_COOKIE_NAME);
    }

    expect((await login(owner.username, 'Wrong-Password-1')).statusCode).toBe(401);
  });

  it('rejects page creation without a session', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/pp-admin/api/pages',
      payload: { title: 'Nope' },
    });

    expect(response.statusCode).toBe(401);
  });

  it('creates a page and serves it publicly once published', async () => {
    const { cookies } = await loginAs(app, 'editor');
    const contentJson = {
      ROOT: {
        type: { resolvedName: 'Container' },
        isCanvas: true,
        props: {},
        nodes: ['heading'],
        linkedNodes: {},
      },
      heading: {
        type: { resolvedName: 'Heading' },
        props: { text: 'Hello from the test', level: 'h1' },
        nodes: [],
        linkedNodes: {},
        parent: 'ROOT',
      },
    };

    const created = await app.inject({
      method: 'POST',
      url: '/pp-admin/api/pages',
      cookies,
      payload: { title: 'About us', contentJson },
    });
    expect(created.statusCode).toBe(201);
    const { id, slug } = created.json().data.page;
    expect(slug).toBe('about-us');

    expect((await app.inject({ url: '/about-us' })).statusCode).toBe(404);

    const published = await app.inject({
      method: 'PUT',
      url: `/pp-admin/api/pages/${id}`,
      cookies,
      payload: { published: true },
    });
    expect(published.statusCode).toBe(200);

    const page = await app.inject({ url: '/about-us' });
    expect(page.statusCode).toBe(200);
    expect(page.headers['content-type']).toContain('text/html');
    expect(page.body).toContain('Hello from the test');
  });

  it('keeps one homepage when another page takes over', async () => {
    const { cookies } = await loginAs(app, 'admin');
    const homepages = async () =>
      (await db.select({ title: pages.title }).from(pages).where(eq(pages.isHomepage, true))).map((p) => p.title);
    expect(await homepages()).toEqual(['Home']);

    const created = await app.inject({
      method: 'POST',
      url: '/pp-admin/api/pages',
      cookies,
      payload: { title: 'Start', published: true, isHomepage: true },
    });
    expect(created.statusCode).toBe(201);
    expect(await homepages()).toEqual(['Start']);

    const [home] = await db.select({ id: pages.id }).from(pages).where(eq(pages.slug, 'home'));
    const updated = await app.inject({
      method: 'PUT',
      url: `/pp-admin/api/pages/${home!.id}`,
      cookies,
      payload: { isHomepage: true },
    });
    expect(updated.statusCode).toBe(200);
    expect(await homepages()).toEqual(['Home']);
  });

  it('lets an invite be used only once, also by two requests at the same time', async () => {
    const { user } = await loginAs(app, 'super_admin');
    await db.insert(invites).values({
      id: 'invite',
      token: hashToken('invite-token'),
      createdBy: user.id,
      expiresAt: new Date(Date.now() + 60_000),
    });
    const register = (username: string) =>
      app.inject({
        method: 'POST',
        url: '/pp-admin/api/auth/register',
        payload: { username, email: `${username}@example.test`, password: TEST_PASSWORD, inviteToken: 'invite-token' },
      });

    const responses = await Promise.all([register('invited-a'), register('invited-b')]);

    expect(responses.filter((r) => r.statusCode === 201)).toHaveLength(1);
    const created = await db.select({ id: users.id }).from(users).where(like(users.username, 'invited-%'));
    expect(created).toHaveLength(1);
  });
});

describe('first setup', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await createTestApp();
    await db.delete(pages);
    await db.delete(invites);
    await db.delete(users);
  });

  afterAll(async () => {
    await app.close();
  });

  it('creates one super admin when two requests arrive at the same time', async () => {
    const register = (username: string) =>
      app.inject({
        method: 'POST',
        url: '/pp-admin/api/auth/register',
        payload: {
          username, email: `${username}@example.test`, password: TEST_PASSWORD, siteName: username, setupToken: getSetupToken(),
        },
      });

    const responses = await Promise.all([register('first-a'), register('first-b')]);

    expect(responses.map((r) => r.statusCode).sort()).toEqual([201, 403]);
    const [admin, ...others] = await db.select().from(users);
    expect(others).toEqual([]);
    expect((await db.select().from(pages)).map((p) => p.authorId)).toEqual([admin!.id]);
    const [title] = await db.select().from(siteSettings).where(eq(siteSettings.key, 'siteTitle'));
    expect(title?.value).toBe(admin!.username);
  });
});
