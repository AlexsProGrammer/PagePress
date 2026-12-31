// Permissions: every route is protected, and nobody can hand out more than they have

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance, RouteOptions } from 'fastify';
import { randomUUID } from 'crypto';
import { eq } from 'drizzle-orm';
import { ALL_PERMISSIONS, type Permission } from '@pagepress/types';
import { buildApp } from '../app.js';
import { db, initializeDatabase } from '../lib/db.js';
import { roles, users } from '../lib/schema.js';
import { loginAs, logIn, createUser, TEST_PASSWORD, type TestSession } from './helpers.js';

const API = '/pp-admin/api';

/** Routes anyone may call */
const PUBLIC = [
  'GET /health', 'GET /health/live', 'GET /health/ready', 'GET /code-runner',
  'POST /auth/register', 'POST /auth/login', 'GET /auth/setup-status',
  'POST /auth/forgot-password', 'POST /auth/reset-password', 'POST /auth/confirm-email',
  'GET /invites/validate/:token', 'GET /settings/public', 'GET /plugin-assets/:id/client.css',
  // The starter layouts are part of PagePress; the first setup shows them before there is an account
  'GET /starters', 'GET /starters/:id/preview',
];
/** Routes that only touch the caller's own account */
const OWN_ACCOUNT = [
  'POST /auth/logout', 'GET /auth/me', 'POST /auth/refresh', 'PUT /auth/profile',
  'GET /auth/sessions', 'DELETE /auth/sessions', 'DELETE /auth/sessions/:id',
  'GET /plugins/admin', 'GET /plugin-assets/:id/admin.js',
];
/** Open to every logged-in user, but each part of the answer needs its own permission (see search.test.ts and dashboard.test.ts) */
const FILTERED = [
  'GET /search', 'GET /dashboard/attention',
  // Only the content types that the user may read
  'GET /content-types', 'GET /content-types/:slug',
  // The permission of the thing that is translated (see languages.test.ts)
  'GET /translations/:kind/:id', 'POST /translations/:kind/:id', 'POST /translations/:kind/:id/up-to-date',
  // Every signed-in user needs the languages of the site
  'GET /translations/languages',
];
/** POST routes that only read, so a viewer may call them */
const READS_VIA_POST = ['POST /dynamic-data/resolve', 'POST /section-templates/export', 'POST /query/preview'];

interface ApiRoute {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  key: string;
  guarded: boolean;
}

function toApiRoutes(options: RouteOptions[]): ApiRoute[] {
  return options.flatMap((route) => {
    // The routes of plugins are looked up when they are called and checked in plugins.test.ts
    if (!route.url.startsWith(`${API}/`) || route.url.startsWith(`${API}/x/`)) return [];
    const url = route.url.replace(/\/$/, '');
    const handlers = [route.preHandler ?? []].flat();
    return [route.method].flat()
      .filter((method) => method !== 'HEAD' && method !== 'OPTIONS')
      .map((method) => ({
        method: method as ApiRoute['method'],
        url,
        key: `${method} ${url.slice(API.length)}`,
        guarded: handlers.some((handler) => 'required' in handler),
      }));
  });
}

describe('permissions', () => {
  let app: FastifyInstance;
  let routes: ApiRoute[];
  let admin: TestSession;
  let editor: TestSession;
  let viewer: TestSession;

  beforeAll(async () => {
    await initializeDatabase();
    const collected: RouteOptions[] = [];
    app = await buildApp({ onRoute: (route) => collected.push(route) });
    await app.ready();
    routes = toApiRoutes(collected);
    [admin, editor, viewer] = await Promise.all([
      loginAs(app, 'admin'), loginAs(app, 'editor'), loginAs(app, 'viewer'),
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  const call = (session: TestSession, method: ApiRoute['method'], url: string, payload?: object) =>
    app.inject({ method, url: `${API}${url}`, cookies: session.cookies, ...(payload ? { payload } : {}) });

  /** Create a custom role as the given session and return a logged-in user that has it */
  async function userWithRole(permissions: Permission[]): Promise<TestSession & { roleId: string }> {
    const roleId = randomUUID();
    await db.insert(roles).values({
      id: roleId,
      name: `role-${roleId}`,
      permissions: Object.fromEntries(permissions.map((name) => [name, true])),
    });
    const session = await loginAs(app, 'viewer');
    await db.update(users).set({ roleId }).where(eq(users.id, session.user.id));
    return { ...session, roleId };
  }

  it('has a permission on every route that is not public', () => {
    expect(routes.length).toBeGreaterThan(50);
    const open = [...PUBLIC, ...OWN_ACCOUNT, ...FILTERED];
    expect(routes.filter((r) => !r.guarded && !open.includes(r.key)).map((r) => r.key)).toEqual([]);
  });

  /** Every reader of pages reports errors of scripts from the pages they open */
  const REPORTS = ['POST /script-errors'];

  it('answers 403 to a viewer on every write route', async () => {
    const writes = routes.filter(
      (r) => r.method !== 'GET' && ![...PUBLIC, ...OWN_ACCOUNT, ...READS_VIA_POST, ...REPORTS].includes(r.key),
    );
    expect(writes.length).toBeGreaterThan(30);

    const allowed: string[] = [];
    for (const route of writes) {
      const url = route.url.replace(/:\w+/g, 'x');
      const response = await app.inject({ method: route.method, url, cookies: viewer.cookies });
      if (response.statusCode !== 403) allowed.push(`${route.key} -> ${response.statusCode}`);
    }
    expect(allowed).toEqual([]);
  });

  it('lets an editor publish, but not change the theme or users', async () => {
    const created = await call(editor, 'POST', '/pages', { title: 'Editor page' });
    const { id } = created.json().data.page;
    expect((await call(editor, 'PUT', `/pages/${id}`, { published: true })).statusCode).toBe(200);
    expect((await call(editor, 'PUT', '/theme', { colors: [] })).statusCode).toBe(403);
    expect((await call(editor, 'POST', '/users', {})).statusCode).toBe(403);
  });

  it('needs pages.publish only when published or isHomepage changes', async () => {
    const writer = await userWithRole(['pages.read', 'pages.create', 'pages.update']);
    expect((await call(writer, 'POST', '/pages', { title: 'Live', published: true })).statusCode).toBe(403);
    expect((await call(writer, 'POST', '/pages', { title: 'Home', isHomepage: true })).statusCode).toBe(403);

    const { id } = (await call(writer, 'POST', '/pages', { title: 'Draft' })).json().data.page;
    const same = await call(writer, 'PUT', `/pages/${id}`, { title: 'Draft 2', published: false, isHomepage: false });
    expect(same.statusCode).toBe(200);
    expect((await call(writer, 'PUT', `/pages/${id}`, { published: true })).statusCode).toBe(403);
    expect((await call(writer, 'PUT', `/pages/${id}`, { isHomepage: true })).statusCode).toBe(403);
  });

  it('does not let page permissions reach templates through the page routes', async () => {
    const { id } = (await call(admin, 'POST', '/templates', { title: 'Custom part' })).json().data.template;
    const writer = await userWithRole([
      'pages.read', 'pages.create', 'pages.update', 'pages.delete', 'templates.read',
    ]);

    expect((await call(writer, 'PUT', `/pages/${id}`, { title: 'Changed' })).statusCode).toBe(403);
    expect((await call(writer, 'PUT', `/theme/page/${id}`, { customBodyClass: 'x' })).statusCode).toBe(403);
    expect((await call(writer, 'POST', `/pages/${id}/duplicate`)).statusCode).toBe(403);
    expect((await call(writer, 'DELETE', `/pages/${id}`)).statusCode).toBe(403);
    expect((await call(writer, 'POST', '/pages', { title: 'T', type: 'template' })).statusCode).toBe(403);
  });

  it('gives a custom role with only media permissions exactly that', async () => {
    const media = await userWithRole(['media.read', 'media.create', 'media.update', 'media.delete']);

    expect((await call(media, 'GET', '/media')).statusCode).toBe(200);
    // Past the permission check: the item just does not exist
    expect((await call(media, 'DELETE', '/media/missing')).statusCode).toBe(404);
    for (const url of ['/pages', '/templates', '/theme', '/settings', '/users', '/roles']) {
      expect((await call(media, 'GET', url)).statusCode, url).toBe(403);
    }
    expect((await call(media, 'GET', '/auth/me')).json().data.user.permissions).toEqual([
      'media.read', 'media.create', 'media.update', 'media.delete',
    ]);
  });

  it('does not let anyone without code.write create a role that has it', async () => {
    const almostAdmin = await userWithRole(ALL_PERMISSIONS.filter((name) => name !== 'code.write'));
    const create = (name: string, permissions: Record<string, boolean>) =>
      call(almostAdmin, 'POST', '/roles', { name, permissions });

    expect((await create('coder', { 'code.write': true })).statusCode).toBe(403);
    const harmless = await create('reader', { 'pages.read': true, 'code.write': false });
    expect(harmless.statusCode).toBe(201);

    const { id } = harmless.json().data.role;
    expect((await call(almostAdmin, 'PUT', `/roles/${id}`, { permissions: { 'code.write': true } })).statusCode).toBe(403);
    expect((await call(almostAdmin, 'PUT', '/roles/role_editor', { description: 'x' })).statusCode).toBe(403);
  });

  it('does not let users, invites or password resets grant more than the caller has', async () => {
    const manager = await userWithRole([
      'pages.read', 'media.read', 'templates.read', 'theme.read', 'settings.read',
      'users.read', 'users.create', 'users.update', 'users.delete', 'invites.read', 'invites.create',
      'content.post.read',
    ]);
    const newUser = (role: string) => {
      const name = `u${randomUUID().slice(0, 8)}`;
      return call(manager, 'POST', '/users', {
        username: name, email: `${name}@example.test`, password: TEST_PASSWORD, role,
      });
    };

    expect((await newUser('viewer')).statusCode).toBe(201);
    expect((await newUser('admin')).statusCode).toBe(403);
    expect((await call(manager, 'POST', '/invites', { role: 'admin' })).statusCode).toBe(403);
    expect((await call(manager, 'PUT', `/users/${viewer.user.id}`, { role: 'admin' })).statusCode).toBe(403);
    expect((await call(manager, 'PUT', `/users/${manager.user.id}`, { role: 'admin' })).statusCode).toBe(403);

    for (const role of ['admin', 'super_admin'] as const) {
      const target = await createUser(role);
      expect((await call(manager, 'PUT', `/users/${target.id}`, { password: TEST_PASSWORD })).statusCode).toBe(403);
      expect((await call(manager, 'DELETE', `/users/${target.id}`)).statusCode).toBe(403);
      expect((await call(manager, 'POST', `/users/${target.id}/unlock`)).statusCode).toBe(403);
    }

    // An admin's invite token is not shown to someone who could not create it
    await call(admin, 'POST', '/invites', { role: 'admin' });
    const listed = (await call(manager, 'GET', '/invites')).json().data.invites;
    expect(listed.find((i: { role: string }) => i.role === 'admin')).not.toHaveProperty('token');
  });

  it('assigns custom roles to users and to invited users', async () => {
    const { roleId } = await userWithRole(['media.read']);

    const updated = await call(admin, 'PUT', `/users/${viewer.user.id}`, { roleId });
    expect(updated.json().data.user).toMatchObject({ role: 'viewer', roleId });
    // Another role ends the sessions, so the user logs in again
    viewer = await logIn(app, viewer.user);
    expect((await call(viewer, 'GET', '/pages')).statusCode).toBe(403);
    await call(admin, 'PUT', `/users/${viewer.user.id}`, { role: 'viewer' });
    viewer = await logIn(app, viewer.user);
    expect((await call(viewer, 'GET', '/pages')).statusCode).toBe(200);

    const { token } = (await call(admin, 'POST', '/invites', { roleId })).json().data.invite;
    const registered = await app.inject({
      method: 'POST',
      url: `${API}/auth/register`,
      payload: { username: 'invited', email: 'invited@example.test', password: TEST_PASSWORD, inviteToken: token },
    });
    expect(registered.json().data.user).toMatchObject({ roleId, permissions: ['media.read'] });
  });

  it('rewrites system roles and renames media.upload at start', async () => {
    const id = randomUUID();
    await db.insert(roles).values({ id, name: 'old', permissions: { 'media.upload': true } });
    await db.update(roles).set({ permissions: {} }).where(eq(roles.id, 'role_editor'));

    await initializeDatabase();

    const [old] = await db.select().from(roles).where(eq(roles.id, id));
    expect(old!.permissions).toEqual({ 'media.create': true });
    const [system] = await db.select().from(roles).where(eq(roles.id, 'role_editor'));
    expect(system!.permissions['pages.publish']).toBe(true);
  });
});
