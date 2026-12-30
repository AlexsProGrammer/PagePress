// First route tests: setup, login, create page, read the public page.
// The tests build on each other and share one database.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createTestApp, loginAs, TEST_PASSWORD } from './helpers.js';
import { SESSION_COOKIE_NAME } from '../middleware/auth.js';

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
      payload: { ...owner, siteName: 'Test Site' },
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
});
