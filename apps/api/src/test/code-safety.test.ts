// One test per way in from AUDIT.md C2. Each tries the attack and checks what the public gets.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import * as fs from 'fs';
import * as path from 'path';
import { createTestApp, loginAs, type TestSession } from './helpers.js';
import { getUploadsDir } from '../lib/db.js';
import sharp from 'sharp';

type Json = Record<string, unknown>;

function node(type: string, props: Json = {}, extra: Json = {}): Json {
  return { type: { resolvedName: type }, props, nodes: [], linkedNodes: {}, parent: 'ROOT', ...extra };
}

function content(nodes: Record<string, Json>): Json {
  return {
    ROOT: node('Container', {}, { isCanvas: true, nodes: Object.keys(nodes), parent: undefined }),
    ...nodes,
  };
}

const SCRIPT = '<script>fetch("/pp-admin/api/users")</script>';
const codeBlock = node('HTMLBlock', { html: `<p>widget</p>${SCRIPT}`, css: '', javascript: '' });

/** An element on its own, as section templates and new global elements are sent */
const single = (element: object) => ({ rootId: 'el', nodes: { el: { ...element, parent: undefined } } });

describe('custom code', () => {
  let app: FastifyInstance;
  let owner: TestSession;
  let editor: TestSession;
  let count = 0;

  beforeAll(async () => {
    app = await createTestApp();
    owner = await loginAs(app, 'super_admin');
    editor = await loginAs(app, 'editor');
  });

  afterAll(async () => {
    await app.close();
  });

  const api = (session: TestSession, method: 'POST' | 'PUT' | 'DELETE', url: string, payload?: Json) =>
    app.inject({ method, url: `/pp-admin/api${url}`, cookies: session.cookies, payload });

  /** Save a page's draft the way the builder does, and put it live if that worked */
  async function save(session: TestSession, id: string, contentJson: Json) {
    const current = await app.inject({ url: `/pp-admin/api/pages/${id}`, cookies: session.cookies });
    const response = await api(session, 'PUT', `/pages/${id}/draft`, { contentJson, baseVersion: current.json().data.page.version });
    if (response.statusCode === 200) await api(session, 'POST', `/pages/${id}/publish`);
    return response;
  }

  async function publish(session: TestSession, contentJson: Json) {
    const slug = `code-${++count}`;
    const response = await api(session, 'POST', '/pages', { title: slug, slug, contentJson, published: true });
    return { response, slug, id: response.json().data?.page.id as string };
  }

  const html = async (slug: string) => (await app.inject({ url: `/${slug}` })).body;

  it('refuses a Code Block from an editor and names the element', async () => {
    const { response, slug } = await publish(editor, content({ evil: codeBlock }));

    expect(response.statusCode).toBe(403);
    expect(response.json().error).toContain('"HTMLBlock" (evil)');
    expect((await app.inject({ url: `/${slug}` })).statusCode).toBe(404);
  });

  it.each([
    ['element CSS', node('Div', { metadata: { customCSS: '</style><script>x()</script>' } })],
    ['an unsafe tag', node('Div', { htmlTag: 'img src=x onerror=x()' })],
    ['an event attribute', node('Div', { elementMetadata: { customAttributes: [{ name: 'OnClick', value: 'x()' }] } })],
    ['a native element', { type: 'div', props: { dangerouslySetInnerHTML: { __html: SCRIPT } }, nodes: [], parent: 'ROOT' }],
  ])('refuses %s from an editor on every save route', async (_name, evil) => {
    const contentJson = content({ evil });
    for (const [url, payload] of [
      ['/pages', { title: 'x', contentJson }],
      ['/section-templates', { name: 'x', contentJson: single(evil) }],
      ['/section-templates/import', { templates: [{ name: 'x', contentJson: single(evil) }] }],
      ['/global-elements', { name: 'x', tree: single(evil) }],
      ['/templates', { title: 'x', contentJson }],
    ] as const) {
      expect((await api(editor, 'POST', url, payload)).statusCode, url).toBe(403);
    }
  });

  it('refuses new code through updates of pages, section templates and global elements', async () => {
    const plain = content({ text: node('Text', { text: 'hi' }) });
    const evil = content({ evil: codeBlock });
    const { id } = await publish(editor, plain);
    const section = (await api(editor, 'POST', '/section-templates', { name: 's', contentJson: single(node('Text', { text: 'hi' })) })).json();
    const global = (await api(editor, 'POST', '/global-elements', { name: 'g', tree: single(node('Text', { text: 'hi' })) })).json();

    expect((await save(editor, id, evil)).statusCode).toBe(403);
    for (const [url, payload] of [
      [`/section-templates/${section.data.sectionTemplate.id}`, { contentJson: single(codeBlock) }],
      [`/global-elements/${global.data.globalElement.id}/draft`, { contentJson: evil, baseVersion: 1 }],
    ] as const) {
      expect((await api(editor, 'PUT', url, payload)).statusCode, url).toBe(403);
    }
  });

  it('neutralises tags, attribute names and links for everybody', async () => {
    const { response, slug } = await publish(owner, content({
      tag: node('Container', { htmlTag: 'script' }),
      attrs: node('Div', {
        metadata: {
          elementId: 'a"><script>x()</script>',
          customAttributes: [
            { name: 'OnClick', value: 'x()' },
            { name: ' onclick', value: 'x()' },
            { name: 'x><script>', value: '' },
            { name: 'href', value: 'javascript:x()' },
            { name: 'data-ok', value: 'kept' },
          ],
        },
      }),
      button: node('Button', { text: 'b', href: 'javascript:x()' }),
      link: node('Link', { text: 'l', href: ' Java\tScript:x()' }),
      heading: node('Heading', { text: 'h', linkUrl: 'data:text/html,x', level: '2><script>' }),
      icon: node('Icon', { size: '1"><script>x()</script>' }),
      css: node('Div', { advancedStyling: { typography: { color: '</style><script>x()</script>' } } }),
    }));
    expect(response.statusCode).toBe(201);

    const full = await html(slug);
    // A tag inside a style block is only text, as long as nothing closes the block early
    expect(full.match(/<\/style>/gi)).toHaveLength(1);
    const page = full.replace(/<style>[\s\S]*?<\/style>/g, '');
    expect(page).not.toMatch(/<script/i);
    expect(page).not.toMatch(/onclick/i);
    expect(page).not.toMatch(/(href|src)="[^"]*(javascript|data):/i);
    expect(page).toContain('data-ok="kept"');
    expect(page).toContain('href="#"');
  });

  it('keeps the owner\'s code when an editor changes text on the same page', async () => {
    const trusted = node('HTMLBlock', { html: `<p>widget</p>${SCRIPT}`, javascript: 'window.a = 1;' });
    const page = (text: string, block: Json = trusted) =>
      content({ text: node('Text', { text }), block });
    const { id, slug } = await publish(owner, page('before'));

    expect((await save(editor, id, page('after'))).statusCode).toBe(200);
    let body = await html(slug);
    expect(body).toContain('after');
    expect(body).toContain(SCRIPT);
    expect(body).toContain('<script>window.a = 1;</script>');

    const changed = node('HTMLBlock', { html: SCRIPT, javascript: 'window.a = 2;' });
    expect((await save(editor, id, page('x', changed))).statusCode).toBe(403);
    const copied = content({ block: trusted, copy: trusted });
    expect((await save(editor, id, copied)).statusCode).toBe(403);
    body = await html(slug);
    expect(body).toContain('window.a = 1;');

    // Removing code is an ordinary edit
    const removed = content({ text: node('Text', { text: 'gone' }) });
    expect((await save(editor, id, removed)).statusCode).toBe(200);
  });

  it('sends page JavaScript unchanged, apart from closing tags', async () => {
    const js = `import('@x/y'); location.href = 'javascript:void(0)'`;
    const { id, slug } = await publish(owner, content({ block: node('HTMLBlock', { javascript: js }) }));
    await api(owner, 'PUT', `/theme/page/${id}`, { customCode: { jsBody: `${js}; "</SCRIPT>"` } });

    const page = await html(slug);
    expect(page).toContain(`<script>${js}</script>`);
    expect(page).toContain(`<script>${js}; "<\\/SCRIPT>"</script>`);
  });

  it('keeps page and site code to users with code.write', async () => {
    const { id } = await publish(editor, content({}));
    for (const customCode of [{ jsHead: 'x()' }, { jsBody: 'x()' }, { css: '</style>' }]) {
      expect((await api(editor, 'PUT', `/theme/page/${id}`, { customCode })).statusCode).toBe(403);
    }

    const settingsAdmin = await loginAs(app, 'viewer');
    const { db } = await import('../lib/db.js');
    const { roles, users } = await import('../lib/schema.js');
    const { eq } = await import('drizzle-orm');
    await db.insert(roles).values({ id: 'settings', name: 'Settings', permissions: { 'settings.update': true } });
    await db.update(users).set({ roleId: 'settings' }).where(eq(users.id, settingsAdmin.user.id));

    const put = (url: string, payload: Json) => api(settingsAdmin, 'PUT', url, payload);
    expect((await put('/settings', { customHeadCode: SCRIPT, siteTitle: 'no' })).statusCode).toBe(403);
    expect((await put('/settings/customFooterCode', { value: SCRIPT })).statusCode).toBe(403);
    expect((await put('/settings', { customHeadCode: '', siteTitle: 'yes' })).statusCode).toBe(200);
    expect((await api(owner, 'PUT', '/settings', { customHeadCode: SCRIPT })).statusCode).toBe(200);
    expect((await api(settingsAdmin, 'DELETE', '/settings/customHeadCode')).statusCode).toBe(403);
    await api(owner, 'DELETE', '/settings/customHeadCode');
  });

  it('sanitises rich text when saving', async () => {
    const dirty = '<p style="color: red"><strong>ok</strong><img src="x" onerror="x()"></p><script>x()</script>';
    const { response } = await publish(owner, content({ text: node('Text', { htmlContent: dirty }) }));
    const stored = response.json().data.page.contentJson.text.props.htmlContent as string;

    expect(stored).toContain('<strong>ok</strong>');
    expect(stored).not.toMatch(/onerror|<script/);
  });

  // ─── Uploads ───

  function upload(filename: string, mime: string, data: string | Buffer) {
    const boundary = 'test-boundary';
    const payload = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${mime}\r\n\r\n`),
      Buffer.from(data),
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    return app.inject({
      method: 'POST',
      url: '/pp-admin/api/media',
      cookies: editor.cookies,
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload,
    });
  }

  it('removes everything active from an SVG', async () => {
    const svg = `<?xml version="1.0"?>
      <!DOCTYPE svg [<!ENTITY a "b">]>
      <svg xmlns="http://www.w3.org/2000/svg" onload="x()" viewBox="0 0 1 1">
        <script>x()</script>
        <foreignObject><body onload="x()"/></foreignObject>
        <h:script xmlns:h="http://www.w3.org/1999/xhtml">x()</h:script>
        <style>&lt;script&gt;x()&lt;/script&gt;</style>
        <style>@import url(https://evil.test/a.css);</style>
        <a href="javascript:x()"><rect fill="url(https://evil.test/a)" width="1" height="1"/></a>
        <image href="https://evil.test/a.png"/>
        <set attributeName="href" to="javascript:x()"/>
        <linearGradient id="g"/><circle r="1" fill="url(#g)" ONCLICK="x()"/>
      </svg>`;
    const response = await upload('a.svg', 'image/svg+xml', svg);
    expect(response.statusCode).toBe(201);
    const { filename } = response.json().data.media;

    const served = await app.inject({ url: `/uploads/${filename}` });
    expect(served.body).not.toMatch(/<script|onload|onclick|foreignObject|evil\.test|javascript:/i);
    expect(served.body).toContain('fill="url(#g)"');
    expect(served.body).toContain('viewBox="0 0 1 1"');
    expect(served.headers['content-security-policy']).toBe('sandbox');
    expect(served.headers['x-content-type-options']).toBe('nosniff');
  });

  it('serves SVGs from before with a sandbox', async () => {
    fs.writeFileSync(path.join(getUploadsDir(), 'old.SVG'), `<svg>${SCRIPT}</svg>`);
    const served = await app.inject({ url: '/uploads/old.SVG' });
    expect(served.headers['content-security-policy']).toBe('sandbox');
  });

  it('takes the file type from the content', async () => {
    expect((await upload('a.png', 'image/png', '<html><script>x()</script>')).statusCode).toBe(400);

    // A real picture: the library decodes photos, so a bare signature would be refused
    const png = await sharp({ create: { width: 1, height: 1, channels: 3, background: '#000000' } }).png().toBuffer();
    const response = await upload('a.svg', 'image/svg+xml', png);
    expect(response.statusCode).toBe(201);
    expect(response.json().data.media).toMatchObject({ mimeType: 'image/png' });
    expect(response.json().data.media.filename).toMatch(/\.png$/);
  });
});
