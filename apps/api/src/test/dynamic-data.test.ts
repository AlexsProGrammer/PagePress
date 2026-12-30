// Dynamic data and visibility conditions: what the visitor gets to see, on the renderer and the public routes

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  DEFAULT_SETTINGS,
  hiddenDevices,
  isVisible,
  rulesUsePersonalData,
  unknownRuleParts,
  type VisibilityRules,
} from '@pagepress/types';
import { renderContentJSON } from '../lib/renderer.js';
import type { RenderContext } from '../lib/render-context.js';
import { createTestApp, loginAs } from './helpers.js';

type Json = Record<string, unknown>;

const GUEST = { loggedIn: false, role: 'visitor', isHomepage: false };
const EDITOR = { loggedIn: true, role: 'editor', isHomepage: false };

function rule(...conditions: Array<[string, string?, string?]>): VisibilityRules {
  return {
    enabled: true,
    groupLogic: 'and',
    groups: [{
      id: 'g1',
      logic: 'and',
      conditions: conditions.map(([subject, operator = 'equals', value = ''], index) => ({
        id: `c${index}`,
        subject,
        operator: operator as VisibilityRules['groups'][number]['conditions'][number]['operator'],
        value,
      })),
    }],
  };
}

function node(type: string, props: Json, nodes: string[] = []): Json {
  return { type: { resolvedName: type }, props, nodes, linkedNodes: {}, parent: 'ROOT' };
}

/** The ROOT of a saved page, which has no parent */
function root(nodes: string[]): Json {
  return { type: { resolvedName: 'Container' }, isCanvas: true, props: {}, nodes, linkedNodes: {} };
}

/** A text block with visibility rules */
function textWithRules(text: string, visibilityRules: VisibilityRules): Json {
  return node('Text', { text, visibilityRules });
}

/** A page with one element on it, rendered for the given viewer */
function page(element: Json, context: Partial<RenderContext> = {}) {
  return renderContentJSON(
    { ROOT: node('Container', {}, ['el']), el: element },
    '',
    undefined,
    { context: { ...ctx(), ...context } },
  );
}

function ctx(viewer: RenderContext['viewer'] = null, title = 'About us'): RenderContext {
  return {
    site: { ...DEFAULT_SETTINGS, siteTitle: 'Acme', siteUrl: 'https://acme.test' },
    page: { id: 'p1', title, slug: 'about-us', isHomepage: false, createdAt: null, authorName: 'owner' },
    viewer,
    item: null,
  };
}

const MEMBER = { username: 'member-secret-name', email: 'member@example.test', role: 'editor' };

describe('visibility rules', () => {
  it('shows an element without rules, or with rules that are switched off', () => {
    expect(isVisible(undefined, GUEST, 'desktop')).toBe(true);
    expect(isVisible({ ...rule(['user.logged_in']), enabled: false }, GUEST, 'desktop')).toBe(true);
    expect(isVisible({ enabled: true, groupLogic: 'and', groups: [] }, GUEST, 'desktop')).toBe(true);
  });

  it('tests logged-in users and visitors apart', () => {
    expect(isVisible(rule(['user.logged_in']), GUEST, 'desktop')).toBe(false);
    expect(isVisible(rule(['user.logged_in']), EDITOR, 'desktop')).toBe(true);
    expect(isVisible(rule(['user.logged_out']), GUEST, 'desktop')).toBe(true);
    expect(isVisible(rule(['user.logged_out']), EDITOR, 'desktop')).toBe(false);
  });

  it('compares the role with every text operator', () => {
    expect(isVisible(rule(['user.role', 'equals', 'editor']), EDITOR, 'desktop')).toBe(true);
    expect(isVisible(rule(['user.role', 'not_equals', 'editor']), EDITOR, 'desktop')).toBe(false);
    expect(isVisible(rule(['user.role', 'contains', 'dit']), EDITOR, 'desktop')).toBe(true);
    expect(isVisible(rule(['user.role', 'not_contains', 'dit']), EDITOR, 'desktop')).toBe(false);
    expect(isVisible(rule(['user.role', 'is_empty']), GUEST, 'desktop')).toBe(false);
    expect(isVisible(rule(['user.role', 'is_not_empty']), GUEST, 'desktop')).toBe(true);
  });

  it('combines conditions in a group with AND or OR', () => {
    const both = { ...rule(['user.logged_in']), groups: [{ id: 'g', logic: 'and' as const, conditions: [
      { id: 'a', subject: 'user.logged_in', operator: 'equals' as const, value: '' },
      { id: 'b', subject: 'page.is_homepage', operator: 'equals' as const, value: '' },
    ] }] };
    expect(isVisible(both, EDITOR, 'desktop')).toBe(false);
    expect(isVisible({ ...both, groups: [{ ...both.groups[0]!, logic: 'or' }] }, EDITOR, 'desktop')).toBe(true);
  });

  it('combines groups with the group logic', () => {
    const groups = (groupLogic: 'and' | 'or'): VisibilityRules => ({
      enabled: true,
      groupLogic,
      groups: [
        { id: 'a', logic: 'and', conditions: [{ id: 'x', subject: 'user.logged_in', operator: 'equals', value: '' }] },
        { id: 'b', logic: 'and', conditions: [{ id: 'y', subject: 'page.is_homepage', operator: 'equals', value: '' }] },
      ],
    });
    expect(isVisible(groups('and'), EDITOR, 'desktop')).toBe(false);
    expect(isVisible(groups('or'), EDITOR, 'desktop')).toBe(true);
  });

  it('treats an empty group as passing', () => {
    expect(isVisible({ enabled: true, groupLogic: 'and', groups: [{ id: 'g', logic: 'and', conditions: [] }] }, GUEST, 'desktop')).toBe(true);
  });

  it('hides an element whose rule it cannot evaluate, and names the unknown part', () => {
    const unknown = rule(['custom.plan', 'equals', 'pro']);
    expect(isVisible(unknown, EDITOR, 'desktop')).toBe(false);
    expect(unknownRuleParts(unknown)).toEqual(['custom.plan']);
    expect(unknownRuleParts(rule(['user.role', 'matches', 'x']))).toEqual(['matches']);
  });

  it('reports the devices on which a device condition hides the element', () => {
    expect(hiddenDevices(rule(['device.desktop']), GUEST)).toEqual(['tablet', 'mobile']);
    expect(hiddenDevices(rule(['device.mobile']), GUEST)).toEqual(['desktop', 'tablet']);
    expect(hiddenDevices(rule(['user.logged_in']), GUEST)).toEqual(['desktop', 'tablet', 'mobile']);
    expect(hiddenDevices(undefined, GUEST)).toEqual([]);
  });

  it('knows which rules depend on the visitor', () => {
    expect(rulesUsePersonalData(rule(['user.logged_in']))).toBe(true);
    expect(rulesUsePersonalData(rule(['page.is_homepage']))).toBe(false);
    expect(rulesUsePersonalData(undefined)).toBe(false);
  });
});

describe('public renderer and visitors', () => {
  it('shows the fallback, not the name of the logged-in user, to a visitor', () => {
    const element = node('Text', {
      text: 'Static text',
      htmlContent: '',
      dynamicBindings: { text: { field: 'user.name', fallback: 'Welcome, guest' } },
    });

    const asGuest = page(element);
    expect(asGuest.html).toContain('Welcome, guest');
    expect(asGuest.html).not.toContain(MEMBER.username);
    expect(asGuest.personal).toBe(true);

    expect(page(element, { viewer: MEMBER }).html).toContain(MEMBER.username);
  });

  it('leaves an element with a logged-in condition out of the HTML and the CSS for visitors', () => {
    const element = textWithRules('Members only', rule(['user.logged_in']));

    const asGuest = page(element);
    expect(asGuest.html).not.toContain('Members only');
    expect(asGuest.html).not.toContain('pp-el');
    expect(asGuest.css).not.toContain('pp-el');
    expect(asGuest.personal).toBe(true);

    const asMember = page(element, { viewer: MEMBER });
    expect(asMember.html).toContain('Members only');
  });

  it('escapes a bound page title, so that it is shown as text', () => {
    const element = node('Heading', {
      text: 'Static',
      htmlContent: '',
      level: 'h2',
      dynamicBindings: { text: { field: 'page.title', fallback: '' } },
    });

    const { html } = page(element, { page: { ...ctx().page!, title: '<script>alert(1)</script>' } });
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
  });

  it('does not output a bound link whose site URL is javascript:', () => {
    const element = node('Link', {
      text: 'Home',
      href: '/',
      dynamicBindings: { href: { field: 'site.url', fallback: '' } },
    });

    const { html } = page(element, {
      site: { ...ctx().site, siteUrl: 'javascript:alert(1)' },
    });
    expect(html).not.toContain('javascript:');
    expect(html).toContain('href="#"');
  });

  it('hides an element on a device with a media query, not in the HTML', () => {
    // Shown on desktop only: hidden on tablet and on mobile
    const element = textWithRules('Only on desktop', rule(['device.desktop']));

    const { html, css } = page(element);
    expect(html).toContain('Only on desktop');
    expect(css).toContain('@media (min-width: 769px) and (max-width: 992px) {\n#pp-el {\n  display: none !important;');
    expect(css).toContain('@media (max-width: 768px) {\n#pp-el {\n  display: none !important;');
    expect(css).not.toContain('min-width: 993px');
  });

  it('hides an element whose condition cannot be read, and logs why', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const element = textWithRules('Secret', rule(['custom.plan', 'equals', 'pro']));

    const { html } = page(element, { viewer: MEMBER });
    expect(html).not.toContain('Secret');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('custom.plan'));
    warn.mockRestore();
  });

  it('marks a page that uses no visitor data as not personal', () => {
    const element = node('Text', { text: 'Hello', dynamicBindings: { text: { field: 'site.title', fallback: '' } } });
    expect(page(element).personal).toBe(false);
  });
});

describe('public routes and the resolve endpoint', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('keeps a personal page out of caches, and the member text out of the guest page', async () => {
    const { cookies, user } = await loginAs(app, 'editor');
    const contentJson = {
      ROOT: root(['name', 'members']),
      name: node('Text', { text: 'Static', htmlContent: '', dynamicBindings: { text: { field: 'user.name', fallback: 'Guest' } } }),
      members: textWithRules('Members only', rule(['user.logged_in'])),
    };
    const created = await app.inject({ method: 'POST', url: '/pp-admin/api/pages', cookies, payload: { title: 'Dynamic visitor page', contentJson } });
    expect(created.statusCode).toBe(201);
    const { id } = created.json().data.page;
    const published = await app.inject({ method: 'PUT', url: `/pp-admin/api/pages/${id}`, cookies, payload: { published: true } });
    expect(published.statusCode).toBe(200);

    const guest = await app.inject({ url: '/dynamic-visitor-page' });
    expect(guest.statusCode).toBe(200);
    expect(guest.headers['cache-control']).toBe('private, no-store');
    expect(guest.body).not.toContain('Members only');
    expect(guest.body).not.toContain(user.username);
    expect(guest.body).toContain('Guest');

    const member = await app.inject({ url: '/dynamic-visitor-page', cookies });
    expect(member.body).toContain('Members only');
    expect(member.body).toContain(user.username);
    expect(member.headers['cache-control']).toBe('private, no-store');
  });

  it('does not mark a page without visitor data as personal', async () => {
    const { cookies } = await loginAs(app, 'editor');
    const contentJson = {
      ROOT: root(['title']),
      title: node('Text', { text: 'Plain', dynamicBindings: { text: { field: 'site.title', fallback: '' } } }),
    };
    const created = await app.inject({ method: 'POST', url: '/pp-admin/api/pages', cookies, payload: { title: 'Plain visitor page', contentJson } });
    const { id } = created.json().data.page;
    await app.inject({ method: 'PUT', url: `/pp-admin/api/pages/${id}`, cookies, payload: { published: true } });

    const response = await app.inject({ url: '/plain-visitor-page' });
    expect(response.statusCode).toBe(200);
    // Stored, but the browser asks again (plan 19). Never "private, no-store", which is for visitor data
    expect(response.headers['cache-control']).toBe('no-cache');
  });

  it('shows a changed page title on the public page once it is published', async () => {
    const { cookies } = await loginAs(app, 'editor');
    const contentJson = {
      ROOT: root(['heading']),
      heading: { ...node('Heading', { text: 'Static', htmlContent: '', level: 'h1', dynamicBindings: { text: { field: 'page.title', fallback: '' } } }), parent: 'ROOT' },
    };
    const created = await app.inject({ method: 'POST', url: '/pp-admin/api/pages', cookies, payload: { title: 'Old title', contentJson } });
    const { id } = created.json().data.page;
    await app.inject({ method: 'PUT', url: `/pp-admin/api/pages/${id}`, cookies, payload: { published: true } });
    expect((await app.inject({ url: '/old-title' })).body).toContain('Old title');

    const renamed = await app.inject({ method: 'PUT', url: `/pp-admin/api/pages/${id}`, cookies, payload: { title: 'New title', published: true } });
    expect(renamed.statusCode).toBe(200);
    // The slug stays the same when the title changes
    const page = await app.inject({ url: '/old-title' });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('New title');
    expect(page.body).not.toContain('Old title');
  });

  it('resolves the fields for the builder with the same values as the page', async () => {
    const { cookies, user } = await loginAs(app, 'editor');
    const response = await app.inject({
      method: 'POST',
      url: '/pp-admin/api/dynamic-data/resolve',
      cookies,
      payload: { fields: ['site.title', 'user.name', 'user.role', 'page.title'] },
    });
    expect(response.statusCode).toBe(200);
    const resolved = response.json().data.resolved;
    expect(resolved['user.name']).toBe(user.username);
    expect(resolved['user.role']).toBe('editor');
    expect(resolved['page.title']).toBe('');
  });

  it('refuses a field that does not exist', async () => {
    const { cookies } = await loginAs(app, 'editor');
    const response = await app.inject({
      method: 'POST',
      url: '/pp-admin/api/dynamic-data/resolve',
      cookies,
      payload: { fields: ['custom.anything'] },
    });
    expect(response.statusCode).toBe(400);
  });
});
