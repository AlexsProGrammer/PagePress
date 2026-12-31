// The developer kit: a plugin made by the generator is built, installed and shows its block on a
// public page; and the three examples work together

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { build, link } from '@pagepress/cli';
import { create, idOf } from 'create-pagepress-plugin';
import { loadPlugins } from '../lib/plugins/loader.js';
import { removePlugin, listPlugins } from '../lib/plugins/lifecycle.js';
import { uploadZip } from './plugin-helpers.js';
import { createTestApp, loginAs } from './helpers.js';
import { blockContent, createTestSite, type TestSite } from './site.js';

const EXAMPLES = fileURLToPath(new URL('../../../../examples/plugins', import.meta.url));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pagepress-devkit-'));

afterAll(() => fs.rmSync(work, { recursive: true, force: true }));

describe('a generated plugin', () => {
  it('is built, installed as ZIP and shows its block on a public page', async () => {
    const folder = create('My First Plugin', path.join(work, 'mine'));
    expect(idOf('My First Plugin')).toBe('my-first-plugin');
    expect(() => create('Again', folder)).toThrow(/not empty/);
    const { zip } = await build(folder);
    expect(fs.existsSync(path.join(folder, 'dist', 'admin.js'))).toBe(true);
    // The admin's React and Zod are not bundled
    expect(fs.readFileSync(path.join(folder, 'dist', 'admin.js'), 'utf8')).toContain('from "zod"');

    const app = await createTestApp();
    const owner = await loginAs(app, 'super_admin');
    await loadPlugins();
    const installed = await uploadZip(app, owner, '/plugins?acceptFullAccess=true', fs.readFileSync(zip));
    expect(installed.statusCode, installed.body).toBe(201);
    const send = (url: string, payload: object) => app.inject({ method: 'POST', url: `/pp-admin/api${url}`, cookies: owner.cookies, payload });
    expect((await send('/plugins/my-first-plugin/activate', {})).statusCode).toBe(200);
    await loadPlugins();

    const page = await send('/pages', {
      title: 'Demo', slug: 'demo', published: true, contentJson: blockContent('my-first-plugin/hello', { text: 'It works' }),
    });
    expect(page.statusCode, page.body).toBe(201);
    expect((await app.inject({ method: 'GET', url: '/demo' })).body).toContain('It works');
    await app.close();
  });

  it('can be linked for development, and removing the link keeps the sources', async () => {
    const folder = create('Linked', path.join(work, 'linked'));
    await build(folder);
    link(folder, path.dirname(path.resolve(process.env.DATABASE_URL!)));
    await loadPlugins();
    expect((await listPlugins()).map((plugin) => plugin.id)).toContain('linked');
    await removePlugin('linked', false);
    expect(fs.existsSync(path.join(folder, 'plugin.json'))).toBe(true);
  });
});

describe('the examples', () => {
  let site: TestSite;

  beforeAll(async () => {
    const folders = ['announcement-bar', 'testimonials', 'reading-time'].map((name) => path.join(EXAMPLES, name));
    for (const folder of folders) await build(folder);
    site = await createTestSite({ plugins: folders });
  }, 60_000);

  afterAll(() => site.close());

  it('show the announcement, escaped', async () => {
    const saved = await site.request('PUT', '/plugins/announcement-bar/settings', { text: 'Sale <now>' });
    expect(saved.status).toBe(200);
    await site.publishBlock('/news', 'Spacer');
    const html = await site.visit('/news');
    expect(html).toContain('Sale &lt;now&gt;');
    expect(html).toContain('announcement-bar/client.css');
  });

  it('show testimonials from their table, changed by the reading time', async () => {
    expect((await site.request('POST', '/x/testimonials/quotes', { name: 'Ada', quote: 'Very good <b>' })).status).toBe(200);
    await site.publishBlock('/quotes', 'testimonials/list');
    const html = await site.visit('/quotes');
    expect(html).toContain('Very good &lt;b&gt; (1 min read)');
    expect(html).toContain('<cite>Ada</cite>');
  });

  it('count the hooks', async () => {
    const { data } = await site.request('GET', '/plugins/hooks');
    const hook = (data as { hooks: Array<{ name: string; handlers: Array<{ owner: string }> }> }).hooks
      .find((entry) => entry.name === 'testimonials.quote')!;
    expect(hook.handlers[0]!.owner).toBe('reading-time');
  });
});
