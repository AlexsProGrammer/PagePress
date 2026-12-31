// The search of the command palette finds only what the user may read

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'crypto';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Permission, SearchResult } from '@pagepress/types';
import { createTestApp, loginAs, type TestSession } from './helpers.js';
import { db } from '../lib/db.js';
import { media, roles, users } from '../lib/schema.js';

describe('search', () => {
  let app: FastifyInstance;
  let admin: TestSession;

  beforeAll(async () => {
    app = await createTestApp();
    admin = await loginAs(app, 'admin');
    const post = (url: string, payload: object) =>
      app.inject({ method: 'POST', url: `/pp-admin/api${url}`, cookies: admin.cookies, payload });
    await post('/pages', { title: 'Zebra page' });
    await post('/templates', { title: 'Zebra template' });
    await db.insert(media).values({
      id: randomUUID(), filename: 'z.png', originalName: 'zebra.png', url: '/uploads/z.png',
      mimeType: 'image/png', size: 1, uploadedBy: admin.user.id,
    });
  });

  afterAll(async () => {
    await app.close();
  });

  const search = async (session: TestSession, q: string) => {
    const response = await app.inject({ url: `/pp-admin/api/search?q=${encodeURIComponent(q)}`, cookies: session.cookies });
    expect(response.statusCode).toBe(200);
    return (response.json().data.results as SearchResult[]).map((r) => `${r.kind}:${r.title}`).sort();
  };

  async function withPermissions(permissions: Permission[]): Promise<TestSession> {
    const roleId = randomUUID();
    await db.insert(roles).values({
      id: roleId,
      name: `search-${roleId}`,
      permissions: Object.fromEntries(permissions.map((name) => [name, true])),
    });
    const session = await loginAs(app, 'viewer');
    await db.update(users).set({ roleId }).where(eq(users.id, session.user.id));
    return session;
  }

  it('finds pages, templates and media', async () => {
    expect(await search(admin, 'zebra')).toEqual(['media:zebra.png', 'page:Zebra page', 'template:Zebra template']);
  });

  it('finds users only with users.read', async () => {
    expect(await search(admin, admin.user.username)).toEqual([`user:${admin.user.username}`]);
    const viewer = await loginAs(app, 'viewer');
    expect(await search(viewer, admin.user.username)).toEqual([]);
  });

  it('leaves out what the role does not allow', async () => {
    expect(await search(await withPermissions(['pages.read']), 'zebra')).toEqual(['page:Zebra page']);
    expect(await search(await withPermissions([]), 'zebra')).toEqual([]);
  });

  it('takes % and _ literally', async () => {
    expect(await search(admin, '%')).toEqual([]);
    expect(await search(admin, 'z_bra')).toEqual([]);
  });

  it('needs a login and a search term', async () => {
    expect((await app.inject({ url: '/pp-admin/api/search?q=a' })).statusCode).toBe(401);
    expect((await app.inject({ url: '/pp-admin/api/search?q=', cookies: admin.cookies })).statusCode).toBe(400);
  });
});
