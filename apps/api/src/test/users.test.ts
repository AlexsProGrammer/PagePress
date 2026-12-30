// The owner cannot be taken over or removed, and deleting a user keeps their content

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { randomUUID } from 'crypto';
import { eq } from 'drizzle-orm';
import { buildApp } from '../app.js';
import { db, initializeDatabase } from '../lib/db.js';
import {
  activityLogs, globalElements, invites, media, pages, sectionTemplates, sessions, users,
} from '../lib/schema.js';
import { createUser, loginAs, TEST_PASSWORD, type TestSession } from './helpers.js';

const API = '/pp-admin/api/users';

describe('users', () => {
  let app: FastifyInstance;
  let owner: TestSession;
  let admin: TestSession;

  /** While above 0, requests wait until that many have passed authentication */
  let holding = 0;
  const waiting: (() => void)[] = [];
  const barrier: preHandlerHookHandler = async () => {
    if (holding === 0) return;
    await new Promise<void>((resolve) => {
      waiting.push(resolve);
      if (waiting.length === holding) waiting.splice(0).forEach((release) => release());
    });
  };

  beforeAll(async () => {
    await initializeDatabase();
    app = await buildApp({
      onRoute: (route) => {
        route.preHandler = [...[route.preHandler ?? []].flat(), barrier];
      },
    });
    await app.ready();
    owner = await loginAs(app, 'super_admin');
    admin = await loginAs(app, 'admin');
  });

  afterAll(async () => {
    await app.close();
  });

  const call = (session: TestSession, method: 'GET' | 'PUT' | 'DELETE' | 'POST', url = '', payload?: object) =>
    app.inject({ method, url: `${API}${url}`, cookies: session.cookies, ...(payload ? { payload } : {}) });

  const roleOf = async (id: string) =>
    (await db.select({ role: users.role }).from(users).where(eq(users.id, id)))[0]?.role;

  /** One item of every kind that references a user */
  async function giveContent(userId: string) {
    const pageId = randomUUID();
    await db.insert(pages).values({ id: pageId, title: 'Theirs', slug: pageId, authorId: userId, isHomepage: true });
    await db.insert(media).values({
      id: randomUUID(), filename: 'a.png', originalName: 'a.png', url: '/uploads/a.png',
      mimeType: 'image/png', size: 1, uploadedBy: userId,
    });
    await db.insert(sectionTemplates).values({ id: randomUUID(), name: 's', contentJson: {}, createdBy: userId });
    await db.insert(globalElements).values({ id: randomUUID(), title: 'g', contentJson: {}, createdBy: userId });
    await db.insert(invites).values({
      id: randomUUID(), token: randomUUID(), createdBy: userId, expiresAt: new Date(Date.now() + 60_000),
    });
    return pageId;
  }

  const ONE_OF_EACH = { pages: 1, media: 1, sectionTemplates: 1, globalElements: 1, invites: 1 };

  it('does not let an admin touch a super admin', async () => {
    const url = `/${owner.user.id}`;
    for (const change of [{ password: TEST_PASSWORD }, { role: 'admin' }, { email: 'taken@example.test' }]) {
      expect((await call(admin, 'PUT', url, change)).statusCode).toBe(403);
    }
    expect((await call(admin, 'DELETE', url)).statusCode).toBe(403);
    expect((await call(admin, 'POST', `${url}/unlock`)).statusCode).toBe(403);
    expect(await roleOf(owner.user.id)).toBe('super_admin');
  });

  it('lets only a super admin create another one', async () => {
    const target = await createUser('editor');
    expect((await call(admin, 'PUT', `/${target.id}`, { role: 'super_admin' })).statusCode).toBe(403);
    expect((await call(admin, 'PUT', `/${admin.user.id}`, { role: 'super_admin' })).statusCode).toBe(403);
    expect((await call(owner, 'PUT', `/${target.id}`, { role: 'super_admin' })).statusCode).toBe(200);
    expect(await roleOf(target.id)).toBe('super_admin');
    expect((await call(owner, 'PUT', `/${target.id}`, { role: 'editor' })).statusCode).toBe(200);
  });

  it('never lets anyone change their own role or delete themselves', async () => {
    expect((await call(owner, 'PUT', `/${owner.user.id}`, { role: 'admin' })).statusCode).toBe(403);
    expect((await call(admin, 'PUT', `/${admin.user.id}`, { role: 'editor' })).statusCode).toBe(403);
    expect((await call(owner, 'DELETE', `/${owner.user.id}`)).statusCode).toBe(403);
  });

  it('hands all content to the caller when a user is deleted', async () => {
    const author = await createUser('editor');
    const pageId = await giveContent(author.id);
    expect((await call(admin, 'GET', `/${author.id}`)).json().data.content).toEqual(ONE_OF_EACH);

    const before = (await call(admin, 'GET', `/${admin.user.id}`)).json().data.content;
    expect((await call(admin, 'DELETE', `/${author.id}`)).statusCode).toBe(200);

    expect(await roleOf(author.id)).toBeUndefined();
    const [page] = await db.select().from(pages).where(eq(pages.id, pageId));
    expect(page).toMatchObject({ authorId: admin.user.id, isHomepage: true });
    const after = (await call(admin, 'GET', `/${admin.user.id}`)).json().data.content;
    for (const key of Object.keys(ONE_OF_EACH)) expect(after[key], key).toBe(before[key] + 1);

    const [log] = await db.select().from(activityLogs).where(eq(activityLogs.entityId, author.id));
    expect(log).toMatchObject({ action: 'user.delete', userId: admin.user.id });
    expect(log!.details).toEqual({ reassignedTo: admin.user.username, ...ONE_OF_EACH });
  });

  it('hands content to the chosen user and ends the sessions', async () => {
    const author = await loginAs(app, 'editor');
    const heir = await createUser('viewer');
    const pageId = await giveContent(author.user.id);

    expect((await call(admin, 'DELETE', `/${author.user.id}`, { reassignTo: author.user.id })).statusCode).toBe(400);
    expect((await call(admin, 'DELETE', `/${author.user.id}`, { reassignTo: 'missing' })).statusCode).toBe(400);
    expect(await roleOf(author.user.id)).toBe('editor');

    expect((await call(admin, 'DELETE', `/${author.user.id}`, { reassignTo: heir.id })).statusCode).toBe(200);
    const [page] = await db.select().from(pages).where(eq(pages.id, pageId));
    expect(page!.authorId).toBe(heir.id);
    expect(await db.select().from(sessions).where(eq(sessions.userId, author.user.id))).toEqual([]);
  });

  // Last: these leave a different super admin behind. Both requests pass every check
  // before either writes, so only the check inside the write can stop the second one.
  describe.each([
    ['demote', (a: TestSession, b: TestSession) => call(a, 'PUT', `/${b.user.id}`, { role: 'admin' })],
    // Handed to a third user, so that the missing caller is not what stops the second request
    ['delete', (a: TestSession, b: TestSession) => call(a, 'DELETE', `/${b.user.id}`, { reassignTo: admin.user.id })],
  ])('when two super admins %s each other at once', (_name, act) => {
    it('keeps one of them', async () => {
      await db.update(users).set({ role: 'admin' }).where(eq(users.role, 'super_admin'));
      const [a, b] = await Promise.all([loginAs(app, 'super_admin'), loginAs(app, 'super_admin')]);
      await giveContent(a.user.id);
      await giveContent(b.user.id);

      holding = 2;
      const codes = (await Promise.all([act(a, b), act(b, a)])).map((r) => r.statusCode);
      holding = 0;

      expect(codes.sort()).toEqual([200, 409]);
      expect(await db.select().from(users).where(eq(users.role, 'super_admin'))).toHaveLength(1);
    });
  });
});
