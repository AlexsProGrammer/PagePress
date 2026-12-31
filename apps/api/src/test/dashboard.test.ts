// The dashboard data, and the choices of the first setup

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { db } from '../lib/db.js';
import { media, notFoundPaths, pages, users } from '../lib/schema.js';
import { getSettings } from '../lib/settings-service.js';
import { getSetupToken } from '../lib/setup-token.js';
import { createTestApp, loginAs, type TestSession } from './helpers.js';

const API = '/pp-admin/api';
let app: FastifyInstance;
let admin: TestSession;
let editor: TestSession;
let viewer: TestSession;

async function get(path: string, session: TestSession) {
  return app.inject({ method: 'GET', url: `${API}/dashboard/${path}`, cookies: session.cookies });
}

beforeAll(async () => {
  app = await createTestApp();
  const setup = await app.inject({
    method: 'POST',
    url: `${API}/auth/register`,
    payload: {
      username: 'first', email: 'first@example.test', password: 'Test-Password-1', setupToken: getSetupToken(),
      siteName: 'Acme', language: 'de-AT', siteUrl: 'https://acme.example', startWith: 'empty',
    },
  });
  expect(setup.statusCode).toBe(201);
  admin = await loginAs(app, 'super_admin');
  editor = await loginAs(app, 'editor');
  viewer = await loginAs(app, 'viewer');
});

afterAll(async () => { await app.close(); });

describe('first setup', () => {
  it('saves the website and starts with an empty homepage', async () => {
    expect(await getSettings()).toMatchObject({ siteTitle: 'Acme', language: 'de-AT', siteUrl: 'https://acme.example' });
    const [home] = await db.select().from(pages).where(eq(pages.isHomepage, true));
    expect((home!.contentJson as { ROOT: { nodes: string[] } }).ROOT.nodes).toEqual([]);
  });
});

describe('recent and drafts', () => {
  it('lists the pages the user created, and unpublished ones as drafts', async () => {
    await app.inject({ method: 'POST', url: `${API}/pages`, cookies: editor.cookies, payload: { title: 'My draft' } });

    const recent = (await get('recent', editor)).json().data.pages;
    expect(recent.map((p: { title: string }) => p.title)).toEqual(['My draft']);
    expect(Date.parse(recent[0].editedAt)).toBeGreaterThan(Date.now() - 60_000);

    const drafts = (await get('drafts', viewer)).json().data.pages;
    expect(drafts.map((p: { title: string }) => p.title)).toEqual(['My draft']);
  });

  it('refuses "continue working" for a viewer', async () => {
    expect((await get('recent', viewer)).statusCode).toBe(403);
  });
});

describe('checklist', () => {
  const done = async (id: string) =>
    (await get('checklist', admin)).json().data.items.find((item: { id: string }) => item.id === id).done;

  it('reacts when a logo is set', async () => {
    expect(await done('logo')).toBe(false);
    await app.inject({ method: 'PUT', url: `${API}/settings`, cookies: admin.cookies, payload: { logoUrl: '/uploads/logo.png' } });
    expect(await done('logo')).toBe(true);
  });

  it('counts a published imprint page', async () => {
    expect(await done('imprint')).toBe(false);
    await app.inject({
      method: 'POST', url: `${API}/pages`, cookies: admin.cookies, payload: { title: 'Impressum', published: true },
    });
    expect(await done('imprint')).toBe(true);
  });

  it('is not for editors', async () => {
    expect((await get('checklist', editor)).statusCode).toBe(403);
  });
});

describe('needs attention', () => {
  it('is empty on a new site, and shows frequent 404s, missing alt texts and an overdue backup', async () => {
    expect((await get('attention', admin)).json().data.items).toEqual([]);

    await db.insert(notFoundPaths).values([
      { path: '/often', hits: 9, lastHitAt: new Date() },
      { path: '/once', hits: 1, lastHitAt: new Date() },
    ]);
    await db.insert(media).values({
      id: 'm1', filename: 'a.png', originalName: 'a.png', url: '/uploads/a.png', mimeType: 'image/png', size: 1,
      uploadedBy: admin.user.id,
    });
    await db.update(users).set({ createdAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) });

    expect((await get('attention', admin)).json().data.items).toEqual([
      { kind: 'notFound', addresses: [{ path: '/often', hits: 9 }] },
      { kind: 'missingAltText', count: 1 },
      { kind: 'noBackup', lastBackupAt: null },
    ]);
    // Backups are for super admins only
    const kinds = (await get('attention', editor)).json().data.items.map((item: { kind: string }) => item.kind);
    expect(kinds).toEqual(['notFound', 'missingAltText']);
  });
});
