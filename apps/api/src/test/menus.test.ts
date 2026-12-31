// Navigation menus and breadcrumbs

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { MenuItemInput } from '@pagepress/types';
import { hooks } from '../lib/hooks.js';
import { createTestApp, loginAs, type TestSession } from './helpers.js';

let app: FastifyInstance;
let owner: TestSession;

beforeAll(async () => {
  app = await createTestApp();
  owner = await loginAs(app, 'super_admin');
});

afterAll(async () => {
  hooks.removeOwner('menu-test');
  await app.close();
});

const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object, session = owner) =>
  app.inject({ method, url: `/pp-admin/api${url}`, cookies: session.cookies, ...(payload ? { payload } : {}) });

async function ok(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) {
  const response = await call(method, url, payload);
  expect(response.statusCode, response.body).toBeLessThan(300);
  return response.json().data;
}

const item = (change: Partial<MenuItemInput>): MenuItemInput => ({
  type: 'url', label: '', targetId: null, url: '', newTab: false, cssClass: '', conditions: null, children: [], ...change,
});

const onlyFor = (subject: string) => ({
  enabled: true, groupLogic: 'and' as const,
  groups: [{ id: 'g', logic: 'and' as const, conditions: [{ id: 'c', subject, operator: 'equals' as const, value: '' }] }],
});

const node = (type: string, props: object, parent: string | null, nodes: string[] = []) => ({
  type: { resolvedName: type }, props, parent, nodes, linkedNodes: {}, isCanvas: nodes.length > 0, displayName: type, custom: {}, hidden: false,
});

async function page(title: string, slug: string, extra: object = {}, content?: object) {
  return (await ok('POST', '/pages', { title, slug, published: true, ...(content && { contentJson: content }), ...extra })).page;
}

const visit = async (url: string, session?: TestSession) =>
  app.inject({ url, ...(session && { cookies: session.cookies }) });

/** The part of a document that one tag holds */
const navOf = (html: string, label: string) => new RegExp(`<nav aria-label="${label}">[\\s\\S]*?</nav>`).exec(html)?.[0] ?? '';

describe('menus', () => {
  let menuId: string;
  let services: { id: string };
  let design: { id: string };

  beforeAll(async () => {
    menuId = (await ok('POST', '/menus', { name: 'Main' })).menu.id;
    const content = {
      ROOT: node('Container', {}, null, ['menu', 'crumbs']),
      menu: node('NavMenu', { menu: menuId }, 'ROOT'),
      crumbs: node('Breadcrumbs', {}, 'ROOT'),
    };
    services = await page('Services', 'services', {}, content);
    design = await page('Design', 'design', { parentId: services.id }, content);
    const draft = await page('Secret plans', 'secret', { published: false });
    await ok('PUT', `/menus/${menuId}`, {
      name: 'Main',
      items: [
        item({ type: 'page', targetId: services.id, children: [item({ type: 'page', targetId: design.id })] }),
        item({ type: 'page', targetId: draft.id }),
        item({ label: 'Login', url: '/pp-admin/', conditions: onlyFor('user.logged_out') }),
        item({ type: 'heading', label: 'More', children: [item({ label: 'Docs', url: 'https://example.test/', newTab: true })] }),
      ],
    });
  });

  it('shows live pages, marks the current one and its parents, and follows a rename', async () => {
    let html = (await visit('/services/design')).body;
    let menu = navOf(html, 'Main');
    expect(menu).toContain('<a href="/services/design" aria-current="page">Design</a>');
    expect(menu.match(/aria-current="page"/g)).toHaveLength(1);
    expect(menu).toMatch(/<li class="pp-current-parent"><div class="pp-nav-row"><a href="\/services">Services/);
    expect(menu).not.toContain('Secret');
    expect(menu).toContain('rel="noopener noreferrer"');

    const breadcrumb = navOf(html, 'Breadcrumb');
    expect(breadcrumb).toContain('<a href="/">Home</a>');
    expect(breadcrumb).toContain('<a href="/services">Services</a>');
    expect(breadcrumb).toContain('<span aria-current="page">Design</span>');

    // Renaming changes the title and the address, without saving the menu
    await ok('PUT', `/pages/${design.id}`, { title: 'Branding', slug: 'branding' });
    await ok('POST', `/pages/${design.id}/publish`, {});
    html = (await visit('/services/branding')).body;
    menu = navOf(html, 'Main');
    expect(menu).toContain('<a href="/services/branding" aria-current="page">Branding</a>');
  });

  it('applies the conditions of an entry and keeps such pages out of caches', async () => {
    const guest = await visit('/services');
    expect(navOf(guest.body, 'Main')).toContain('Login');
    expect(guest.headers['cache-control']).toBe('private, no-store');
    expect(navOf((await visit('/services', owner)).body, 'Main')).not.toContain('Login');
  });

  it('marks pages that are offline or deleted in the editor', async () => {
    const { menu } = await ok('GET', `/menus/${menuId}`);
    const offline = menu.items[1].targetId;
    expect(menu.targets[offline]).toMatchObject({ status: 'offline', title: 'Secret plans' });
    await ok('DELETE', `/pages/${offline}`);
    expect((await ok('GET', `/menus/${menuId}`)).menu.targets[offline].status).toBe('missing');
  });

  it('keeps the IDs of entries, and lets a plugin add one', async () => {
    const before = (await ok('GET', `/menus/${menuId}`)).menu;
    const saved = (await ok('PUT', `/menus/${menuId}`, { name: 'Main', items: before.items })).menu;
    expect(saved.items.map((one: MenuItemInput) => one.id)).toEqual(before.items.map((one: MenuItemInput) => one.id));

    hooks.filters.on('menu.items', (items, ctx) => [...items, { id: 'p', label: `Cart of ${ctx.menuName}`, url: 'javascript:alert(1)' }], { owner: 'menu-test' });
    const html = navOf((await visit('/services')).body, 'Main');
    expect(html).toContain('Cart of Main');
    expect(html).not.toContain('javascript:');
    hooks.removeOwner('menu-test');
  });

  it('refuses a fourth level, unsafe addresses and unknown fields', async () => {
    const link = item({ label: 'x', url: '/x' });
    const deep = item({ ...link, children: [item({ ...link, children: [item({ ...link, children: [link] })] })] });
    for (const bad of [
      deep, item({ label: 'x', url: 'javascript:alert(1)' }), item({ label: 'x', url: 'data:text/html,x' }),
      item({ type: 'page' }), item({ type: 'heading' }), item({ ...link, cssClass: 'a"><b' }), { ...link, extra: 1 },
    ]) {
      expect((await call('PUT', `/menus/${menuId}`, { name: 'Main', items: [bad] })).statusCode, JSON.stringify(bad)).toBe(400);
    }
  });

  it('asks for menus.update to change a menu', async () => {
    const viewer = await loginAs(app, 'viewer');
    for (const [method, url, body] of [
      ['POST', '/menus', { name: 'x' }], ['PUT', `/menus/${menuId}`, { name: 'x', items: [] }],
      ['DELETE', `/menus/${menuId}`], ['GET', `/menus/${menuId}`], ['GET', '/menus/targets'],
    ] as const) {
      expect((await call(method, url, body, viewer)).statusCode, `${method} ${url}`).toBe(403);
    }
    expect((await call('GET', '/menus', undefined, viewer)).statusCode).toBe(200);
    expect((await call('GET', '/menus', undefined, await loginAs(app, 'editor'))).statusCode).toBe(200);
    expect((await app.inject({ url: '/pp-admin/api/menus' })).statusCode).toBe(401);
  });

  it('gives an entry the type and category in its breadcrumbs', async () => {
    await ok('POST', '/content-types', { slug: 'guide', name: 'Guides', settings: { builder: false } });
    const { entry } = await ok('POST', '/entries', { type: 'guide', title: 'Start here', published: true });
    await ok('POST', '/templates', {
      title: 'Guide', templateType: 'single', published: true,
      contentJson: { ROOT: node('Container', {}, null, ['crumbs']), crumbs: node('Breadcrumbs', {}, 'ROOT') },
    });
    const breadcrumb = navOf((await visit(entry.path)).body, 'Breadcrumb');
    expect(breadcrumb).toContain('<a href="/guide">Guides</a>');
    expect(breadcrumb).toContain('<span aria-current="page">Start here</span>');
  });

  it('deletes a menu with its entries; the block then shows nothing', async () => {
    await ok('DELETE', `/menus/${menuId}`);
    expect((await call('GET', `/menus/${menuId}`)).statusCode).toBe(404);
    expect((await visit('/services')).body).not.toContain('pp-nav-panel" id');
  });
});
