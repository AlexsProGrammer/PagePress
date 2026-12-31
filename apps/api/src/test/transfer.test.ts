import { beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { pack } from 'tar-stream';
import { eq, ne } from 'drizzle-orm';
import { createTestApp, loginAs, type TestSession } from './helpers.js';
import { db } from '../lib/db.js';
import * as schema from '../lib/schema.js';
import { refreshMediaCache } from '../lib/media-library.js';
import { clearSettingsCache } from '../lib/settings-service.js';

let app: FastifyInstance;
let admin: TestSession;

beforeAll(async () => {
  app = await createTestApp();
  admin = await loginAs(app, 'super_admin');
});

const BOUNDARY = 'pp-boundary';
const multipart = (file: Buffer, fields: Record<string, string> = {}) => ({
  headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
  payload: Buffer.concat([
    ...Object.entries(fields).map(([name, value]) => Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`)),
    Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="f"\r\n\r\n`), file, Buffer.from(`\r\n--${BOUNDARY}--\r\n`),
  ]),
});

const api = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object, session = admin) =>
  app.inject({ method, url: `/pp-admin/api${url}`, cookies: session.cookies, ...(payload && { payload }) });
const send = (url: string, file: Buffer, fields?: Record<string, string>, session = admin) =>
  app.inject({ method: 'POST', url: `/pp-admin/api/transfer${url}`, cookies: session.cookies, ...multipart(file, fields) });

const node = (type: string, props: object, parent: string | null, nodes: string[] = []) =>
  ({ type: { resolvedName: type }, props, parent, nodes, linkedNodes: {}, isCanvas: type === 'Container', displayName: type, custom: {}, hidden: false });
const doc = (children: Record<string, object>) => ({ ROOT: node('Container', {}, null, Object.keys(children)), ...children });

/** Every public page, without what differs between two installations: IDs and file names */
async function publicPages(paths: string[]) {
  const result: Record<string, string> = {};
  for (const path of paths) {
    const response = await app.inject({ url: path });
    expect(response.statusCode, path).toBe(200);
    result[path] = response.body
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, 'ID')
      .replace(/(token|nonce)="[^"]*"/g, '$1=""');
  }
  return result;
}

/** Empty the content, as a new installation would be */
async function emptySite() {
  for (const table of [schema.importRefs, schema.menuItems, schema.menus, schema.entryRelations, schema.entryTerms, schema.entryIndex, schema.entries,
    schema.pageSettings, schema.pageRevisions, schema.pages, schema.redirects, schema.media, schema.styleClasses, schema.globalElements, schema.terms, schema.taxonomies]) {
    await db.delete(table);
  }
  await db.delete(schema.contentTypes).where(ne(schema.contentTypes.slug, 'post'));
  await db.delete(schema.siteSettings).where(eq(schema.siteSettings.key, 'siteId'));
  clearSettingsCache();
  await refreshMediaCache();
}

describe('moving a site', () => {
  let file: Buffer;

  it('exports, imports into an empty site and shows the same pages', async () => {
    const png = await sharp({ create: { width: 900, height: 600, channels: 3, background: '#336699' } }).png().toBuffer();
    const media = (await app.inject({ method: 'POST', url: '/pp-admin/api/media', cookies: admin.cookies, ...multipart(png) })).json().data.media;
    const styleClass = (await api('POST', '/style-classes', { name: 'loud', styling: { advancedStyling: { typography: { color: '#ff0000' } } } })).json().data.styleClass;
    const global = (await api('POST', '/global-elements', { name: 'Note', tree: { rootId: 'g1', nodes: { g1: node('Text', { htmlContent: '<p>Shared note</p>' }, null) } } })).json().data.globalElement;
    const type = await api('POST', '/content-types', { slug: 'project', name: 'Projects', fields: [{ id: 'f1', key: 'client', type: 'text', label: 'Client' }, { id: 'f2', key: 'next', type: 'relation', label: 'Next', target: 'project' }], settings: { public: true, builder: true } });
    expect(type.statusCode, type.body).toBe(201);
    const first = (await api('POST', '/entries', { type: 'project', title: 'First', published: true, data: { client: 'Acme' } })).json().data.entry;
    await api('POST', '/entries', { type: 'project', title: 'Second', published: true, data: { next: [first.id] } });
    const content = doc({
      h: node('Heading', { level: 1, htmlContent: 'Welcome', metadata: { appliedClasses: [styleClass.id] } }, 'ROOT'),
      i: node('Image', { src: media.url, alt: 'Blue' }, 'ROOT'),
      g: node('GlobalElement', { globalElementId: global.id }, 'ROOT'),
    });
    const home = await api('POST', '/pages', { title: 'Home', slug: 'home', contentJson: content, published: true, isHomepage: true });
    expect(home.statusCode, home.body).toBe(201);
    const about = (await api('POST', '/pages', { title: 'About', slug: 'about', published: true })).json().data.page;
    const menu = (await api('POST', '/menus', { name: 'Main' })).json().data.menu;
    await api('PUT', `/menus/${menu.id}`, { name: 'Main', items: [{ type: 'page', targetId: about.id, label: 'Us' }] });
    await api('PUT', `/pages/${about.id}`, { title: 'About' });
    const team = await api('POST', '/pages', { title: 'Team', slug: 'team', parentId: about.id, published: true, contentJson: doc({ m: node('NavMenu', { menu: menu.id }, 'ROOT') }) });
    expect(team.statusCode, team.body).toBe(201);

    const paths = ['/', '/about', '/about/team', '/project/first', '/project/second'];
    const before = await publicPages(paths);
    expect(before['/']).toContain('Shared note');
    expect(before['/about/team']).toContain('Us');

    const exported = await api('POST', '/transfer/export', {});
    expect(exported.statusCode, exported.body).toBe(200);
    file = exported.rawPayload;
    expect(file.toString('latin1')).not.toContain(admin.user.email);

    await emptySite();
    expect((await app.inject({ url: '/about' })).statusCode).toBe(404);

    const analyzed = (await send('/report', file)).json().data;
    expect(analyzed.counts.blocked, JSON.stringify(analyzed.items)).toBe(0);
    expect(analyzed.counts.new).toBeGreaterThan(5);
    const imported = await send('/import', file);
    expect(imported.statusCode, imported.body).toBe(200);

    const after = await publicPages(paths);
    // Images have new file names
    const names = (text: string) => text.replace(/ID(-w\d+)?\.(png|webp)/g, 'FILE$1.$2');
    for (const path of paths) expect(names(after[path]!), path).toBe(names(before[path]!));
    const [image] = await db.select().from(schema.media);
    expect(image!.id).not.toBe(media.id);
    expect((await app.inject({ url: image!.url })).statusCode).toBe(200);
  });

  it('does not make anything twice, and offers to skip, replace or keep both', async () => {
    const again = (await send('/import', file)).json().data;
    expect(again.created).toBe(0);
    expect(await db.select().from(schema.media)).toHaveLength(1);

    const [about] = await db.select().from(schema.pages).where(eq(schema.pages.slug, 'about'));
    await api('PUT', `/pages/${about!.id}`, { title: 'Changed here' });
    const report = (await send('/report', file)).json().data;
    const item = report.items.find((one: { title: string }) => one.title === 'About');
    expect(item.status).toBe('changed');

    expect((await send('/import', file)).json().data.replaced).toBe(0);
    expect((await send('/import', file, { choices: JSON.stringify({ [item.key]: 'replace' }) })).json().data.replaced).toBe(1);
    expect((await db.select().from(schema.pages).where(eq(schema.pages.id, about!.id)))[0]!.title).toBe('About');

    await api('PUT', `/pages/${about!.id}`, { title: 'Changed again' });
    expect((await send('/import', file, { choices: JSON.stringify({ [item.key]: 'both' }) })).json().data.created).toBe(1);
    expect((await db.select().from(schema.pages)).map((page) => page.slug)).toContain('about-2');
  });

  const siteFile = async (site: object, files: Record<string, string> = {}) => {
    const archive = pack();
    archive.entry({ name: 'site.json' }, JSON.stringify({ format: 'pagepress-site', version: 1, source: 'foreign', exportedAt: '2027-01-01', ...site }));
    for (const [name, data] of Object.entries(files)) archive.entry({ name }, data);
    archive.finalize();
    const chunks: Buffer[] = [];
    for await (const chunk of archive) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks);
  };
  const page = (id: string, contentJson: object) => ({ id, title: id, slug: id, type: 'page', templateType: null, parentId: null, contentJson, draftJson: null, settings: null, published: false, isHomepage: false, conditions: null });

  it('treats a foreign file as untrusted', async () => {
    const editor = await loginAs(app, 'editor');
    expect((await send('/import', await siteFile({}), {}, editor)).statusCode).toBe(403);
    expect((await send('/report', Buffer.from('nonsense'))).statusCode).toBe(400);
    expect((await send('/report', await siteFile({}, { '../evil.txt': 'x' }))).statusCode).toBe(400);
    expect((await send('/report', await siteFile({ users: [] }))).statusCode).toBe(400);

    // An admin without code.write
    const roles = (await api('POST', '/roles', { name: 'mover', permissions: { 'site.transfer': true, 'pages.create': true, 'pages.read': true, 'media.create': true } }));
    expect(roles.statusCode, roles.body).toBe(201);
    const mover = await loginAs(app, 'viewer');
    await db.update(schema.users).set({ roleId: roles.json().data.role.id }).where(eq(schema.users.id, mover.user.id));
    const hostile = await siteFile({
      pages: [
        page('code-page', doc({ x: node('HTMLBlock', { javascript: 'steal()' }, 'ROOT') })),
        page('broken-page', { ROOT: node('Container', {}, null, ['missing']) }),
        page('good-page', doc({ t: node('Text', { htmlContent: '<p>ok<script>steal()</script></p>' }, 'ROOT') })),
      ],
      media: [{ id: 'media-0001', filename: 'evil.png', originalName: 'evil.png', title: null, altText: null, focalPoint: null }],
    }, { 'media/evil.png': '<html><script>steal()</script></html>' });
    const result = (await send('/import', hostile, {}, mover)).json().data;
    const status = Object.fromEntries(result.items.map((item: { title: string; status: string }) => [item.title, item.status]));
    expect(status).toMatchObject({ 'code-page': 'blocked', 'broken-page': 'blocked', 'good-page': 'new', 'evil.png': 'blocked' });
    const [good] = await db.select().from(schema.pages).where(eq(schema.pages.slug, 'good-page'));
    expect(JSON.stringify(good!.contentJson)).not.toContain('steal');
  });
});
