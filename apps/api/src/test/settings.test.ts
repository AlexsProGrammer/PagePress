// Every setting is saved, read back and shows up on the public site

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { SETTINGS_GROUPS, settingsShape, type SettingsKey } from '@pagepress/types';
import { createTestApp, loginAs, type TestSession } from './helpers.js';
import { db } from '../lib/db.js';
import { activityLogs, roles, siteSettings, users } from '../lib/schema.js';

let app: FastifyInstance;
let owner: TestSession;
let pageId: string;

type Json = Record<string, unknown>;

beforeAll(async () => {
  app = await createTestApp();
  owner = await loginAs(app, 'super_admin');
  const created = await api(owner, 'POST', '/pages', { title: 'Start', published: true });
  pageId = created.json().data.page.id;
});

afterAll(async () => {
  await app.close();
});

function api(session: TestSession, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: Json) {
  return app.inject({ method, url: `/pp-admin/api${url}`, cookies: session.cookies, payload });
}

const stored = async () => (await api(owner, 'GET', '/settings')).json().data.settings as Json;
const publicPage = async (url = '/') => (await app.inject({ url })).body;

/** The page chosen as homepage exists only at runtime */
const example = (key: SettingsKey): unknown => key === 'homepageId' ? pageId : settingsShape[key].meta()?.example;

describe('every field', () => {
  const keys = Object.keys(settingsShape) as SettingsKey[];

  it('belongs to a tab', () => {
    expect(Object.values(SETTINGS_GROUPS).flat().sort()).toEqual([...keys].sort());
  });

  it.each(keys)('%s is saved and read back', async (key) => {
    const value = example(key);
    expect(value, `${key} needs .meta({ example })`).toBeDefined();

    const response = await api(owner, 'PUT', '/settings', { [key]: value });
    expect(response.statusCode, response.body).toBe(200);
    expect((await stored())[key]).toEqual(value);
    expect((await api(owner, 'GET', `/settings/${key}`)).json().data.value).toEqual(value);
  });
});

describe('validation', () => {
  it.each([
    { siteName: 'x' },
    { metaKeywords: 'x' },
    { socialLinks: { mastodon: 'https://example.com' } },
    { siteUrl: 'javascript:alert(1)' },
    { logoUrl: 'http://example.com/logo.png' },
    { faviconUrl: '/etc/passwd' },
    { titleTemplate: '%site%' },
    { language: 'english language' },
    { googleAnalyticsId: "G-1');alert(1)//" },
    { homepageId: 'missing' },
  ])('refuses %o and changes nothing', async (payload) => {
    const before = await stored();
    const response = await api(owner, 'PUT', '/settings', { siteDescription: 'changed', ...payload });
    expect(response.statusCode, response.body).toBe(400);
    expect(await stored()).toEqual(before);
  });

  it('refuses unknown keys on the single setting routes', async () => {
    for (const method of ['GET', 'DELETE'] as const) {
      expect((await api(owner, method, '/settings/setupComplete')).statusCode).toBe(400);
    }
    expect((await api(owner, 'PUT', '/settings/nope', { value: 1 })).statusCode).toBe(400);
  });
});

describe('permissions', () => {
  it('needs pages.publish for the homepage and code.write for Analytics', async () => {
    const limited = await loginAs(app, 'viewer');
    await db.insert(roles).values({ id: 'only-settings', name: 'Only settings', permissions: { 'settings.update': true, 'settings.read': true } });
    await db.update(users).set({ roleId: 'only-settings' }).where(eq(users.id, limited.user.id));
    const other = (await api(owner, 'POST', '/pages', { title: 'Other', published: true })).json().data.page.id;

    expect((await api(limited, 'PUT', '/settings', { homepageId: other })).statusCode).toBe(403);
    expect((await api(limited, 'PUT', '/settings', { googleAnalyticsId: 'G-OTHER1234' })).statusCode).toBe(403);
    // Sending what is already there changes nothing and needs nothing more
    expect((await api(limited, 'PUT', '/settings', { homepageId: pageId, siteDescription: 'ok' })).statusCode).toBe(200);
  });

  it('logs what was changed', async () => {
    await api(owner, 'PUT', '/settings', { siteDescription: 'logged' });
    const entries = await db.select().from(activityLogs).where(eq(activityLogs.action, 'settings.update'));
    expect(entries.map((entry) => entry.entityName)).toContain('siteDescription');
  });
});

describe('public site', () => {
  beforeAll(async () => {
    const response = await api(owner, 'PUT', '/settings', {
      siteTitle: 'Acme $& Co', titleTemplate: '%page% - %site%', language: 'de', siteUrl: 'https://acme.example',
      faviconUrl: '/uploads/icon.png', socialImageUrl: '/uploads/social.jpg', logoUrl: '/uploads/logo.png',
      googleAnalyticsId: 'G-ABC123DEF4', allowIndexing: true, homepageId: pageId,
    });
    expect(response.statusCode, response.body).toBe(200);
  });

  it('uses the settings', async () => {
    for (const html of [await publicPage(), await publicPage('/does-not-exist')]) {
      expect(html).toContain('<html lang="de">');
      expect(html).toContain('<link rel="icon" href="/uploads/icon.png" />');
      expect(html).toContain('gtag/js?id=G-ABC123DEF4');
    }
    const html = await publicPage();
    expect(html).toContain('<title>Start - Acme $&amp; Co</title>');
    expect(html).toContain('<meta property="og:image" content="https://acme.example/uploads/social.jpg" />');
    expect(html).not.toContain('noindex');
  });

  it('asks not to be listed when indexing is off', async () => {
    await api(owner, 'PUT', '/settings', { allowIndexing: false });
    expect(await publicPage()).toContain('<meta name="robots" content="noindex" />');
    expect(await publicPage('/sitemap.xml')).not.toContain('<loc>');
    expect(await publicPage('/robots.txt')).not.toContain('Sitemap:');
  });

  it('does not count previews in Analytics', async () => {
    const preview = await api(owner, 'GET', `/pages/${pageId}/preview`);
    expect(preview.body).not.toContain('googletagmanager');
  });

  it('offers logo and social links as dynamic data', async () => {
    const response = await api(owner, 'POST', '/dynamic-data/resolve', { fields: ['site.logo', 'site.social.facebook'] });
    expect(response.json().data.resolved).toEqual({
      'site.logo': '/uploads/logo.png', 'site.social.facebook': 'https://facebook.com/acme',
    });
  });

  it('moves the homepage', async () => {
    const other = (await api(owner, 'POST', '/pages', { title: 'New start', published: true })).json().data.page.id;
    await api(owner, 'PUT', '/settings', { homepageId: other });
    expect(await publicPage()).toContain('<title>New start - ');
  });

  it('keeps a stored value that no longer passes validation', async () => {
    await db.update(siteSettings).set({ value: 'http://old.example/logo.png' }).where(eq(siteSettings.key, 'logoUrl'));
    const { clearSettingsCache } = await import('../lib/settings-service.js');
    clearSettingsCache();
    expect((await stored()).logoUrl).toBe('http://old.example/logo.png');
  });
});

it('shows a quoted site name from an old database without quotes', async () => {
  const { MIGRATIONS_DIR } = await import('../lib/migrate.js');
  const { readFileSync } = await import('fs');
  const { sql } = await import('drizzle-orm');
  const migration = readFileSync(`${MIGRATIONS_DIR}/0004_decode_site_title.sql`, 'utf8');
  const { clearSettingsCache } = await import('../lib/settings-service.js');

  for (const [before, after] of [
    ['"Acme Site"', 'Acme Site'], // what the old setup stored
    ['Acme Site', 'Acme Site'],
    ['"Best" Cafe', '"Best" Cafe'],
    ['123', '123'],
  ]) {
    await db.update(siteSettings).set({ value: before }).where(eq(siteSettings.key, 'siteTitle'));
    await db.run(sql.raw(migration));
    clearSettingsCache();
    expect((await stored()).siteTitle).toBe(after);
  }
});
