// Section templates keep everything inside them; global elements are stored once

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'crypto';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createTestApp, loginAs, type TestSession } from './helpers.js';
import { db } from '../lib/db.js';
import { globalElements, pages } from '../lib/schema.js';

type Json = Record<string, unknown>;

const node = (type: string, parent: string | undefined, props: Json = {}, nodes: string[] = []) => ({
  type: { resolvedName: type }, isCanvas: nodes.length > 0, props, parent, nodes, linkedNodes: {},
  displayName: type, custom: {}, hidden: false,
});

/** A heading with its own HTML ID and CSS, as an element of its own */
const heading = (text: string) => ({
  rootId: 'head',
  nodes: {
    head: node('Heading', undefined, {
      text, level: 'h2', metadata: { elementId: 'el-head', customCSS: '#el-head { letter-spacing: 3px; }' },
    }),
  },
});

const reference = (parent: string, id: string) => node('GlobalElement', parent, { globalElementId: id });

const pageWith = (...ids: string[]) => ({
  ROOT: node('Container', undefined, {}, ids.map((_, i) => `ref${i}`)),
  ...Object.fromEntries(ids.map((id, i) => [`ref${i}`, reference('ROOT', id)])),
});

describe('section templates and global elements', () => {
  let app: FastifyInstance;
  let owner: TestSession;
  let editor: TestSession;

  beforeAll(async () => {
    app = await createTestApp();
    owner = await loginAs(app, 'super_admin');
    editor = await loginAs(app, 'editor');
  });

  afterAll(async () => {
    await app.close();
  });

  const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: Json, session = owner) =>
    app.inject({ method, url: `/pp-admin/api${url}`, cookies: session.cookies, payload });

  async function createElement(text: string, tree: Json = heading(text)) {
    const response = await call('POST', '/global-elements', { name: text, tree });
    expect(response.statusCode, response.body).toBe(201);
    return response.json().data.globalElement as { id: string; contentJson: Json };
  }

  async function createPage(contentJson: Json) {
    const slug = `global-${randomUUID().slice(0, 8)}`;
    const response = await call('POST', '/pages', { title: slug, slug, contentJson, published: true });
    expect(response.statusCode, response.body).toBe(201);
    const id = response.json().data.page.id as string;
    return { id, live: async () => (await app.inject({ url: `/${slug}` })).body };
  }

  const stored = async (id: string) => (await db.select().from(pages).where(eq(pages.id, id)))[0]!;

  /** Change an element's text and save it as its draft */
  async function editElement(id: string, text: string) {
    const element = (await call('GET', `/global-elements/${id}`)).json().data.globalElement;
    const contentJson = element.draftJson ?? element.contentJson;
    contentJson.head.props.text = text;
    return call('PUT', `/global-elements/${id}/draft`, { contentJson, baseVersion: element.version });
  }

  it('keeps a whole section, and accepts no description', async () => {
    const tree = {
      rootId: 'sec',
      nodes: {
        sec: node('Section', undefined, {}, ['row']),
        row: node('Row', 'sec', {}, ['a', 'b']),
        a: node('Column', 'row', {}, ['img']),
        b: node('Column', 'row'),
        img: node('Image', 'a', { src: '/uploads/x.png' }),
      },
    };
    const created = await call('POST', '/section-templates', { name: 'Hero', description: null, contentJson: tree });
    expect(created.statusCode, created.body).toBe(201);
    const id = created.json().data.sectionTemplate.id;

    const template = (await call('GET', `/section-templates/${id}`)).json().data.sectionTemplate;
    expect(template.incomplete).toBe(false);
    expect(Object.keys(template.contentJson.nodes)).toHaveLength(5);

    const preview = await call('GET', `/section-templates/${id}/preview`);
    expect(preview.headers['content-type']).toContain('text/html');
    expect(preview.body).toContain('src="/uploads/x.png"');
    expect(preview.body).toContain('noindex');
  });

  it('marks a template of an earlier version as incomplete', async () => {
    const response = await call('POST', '/section-templates/import', {
      templates: [{ name: 'Old', contentJson: node('Section', 'ROOT', {}, ['never-saved']) }],
    });
    expect(response.statusCode, response.body).toBe(201);
    const id = response.json().data.imported[0].id;

    expect((await call('GET', `/section-templates/${id}`)).json().data.sectionTemplate.incomplete).toBe(true);
    expect((await call('GET', `/section-templates/${id}/preview`)).statusCode).toBe(200);
  });

  it('shows a published change of an element on every page that uses it', async () => {
    const { id } = await createElement('Shared one');
    const first = await createPage(pageWith(id));
    const second = await createPage(pageWith(id, id));

    expect(await first.live()).toContain('Shared one');
    // The same element twice: two different IDs, and the custom CSS follows
    const html = await second.live();
    expect(html).toContain('id="pp-ref0-el-head"');
    expect(html).toContain('id="pp-ref1-el-head"');
    expect(html).toContain('#pp-ref0-el-head { letter-spacing: 3px; }');
    expect(html).toContain('#pp-ref1-el-head { letter-spacing: 3px; }');

    expect((await editElement(id, 'Shared two')).statusCode).toBe(200);
    expect(await first.live()).not.toContain('Shared two');

    expect((await call('POST', `/global-elements/${id}/publish`)).statusCode).toBe(200);
    expect(await first.live()).toContain('Shared two');
    expect(await second.live()).toContain('Shared two');

    const history = (await call('GET', `/global-elements/${id}/revisions`)).json().data.revisions;
    expect(history.map((r: { kind: string }) => r.kind)).toContain('publish');
    const preview = await call('GET', `/global-elements/${id}/preview`);
    expect(preview.body).toContain('Shared two');
  });

  it('keeps and restores older versions of an element', async () => {
    const { id } = await createElement('Version one');
    await editElement(id, 'Version two');
    await call('POST', `/global-elements/${id}/publish`);
    const revisions = (await call('GET', `/global-elements/${id}/revisions`)).json().data.revisions;
    const oldest = revisions.at(-1).id;

    expect((await call('POST', `/global-elements/${id}/revisions/${oldest}/restore`)).statusCode).toBe(200);

    const element = (await call('GET', `/global-elements/${id}`)).json().data.globalElement;
    expect(element.draftJson.head.props.text).toBe('Version one');
    expect(element.contentJson.head.props.text).toBe('Version two');
  });

  it('refuses an element inside itself, directly or through another', async () => {
    const outer = await createElement('Outer', {
      rootId: 'box', nodes: { box: node('Div', undefined) },
    });
    const inner = await createElement('Inner');
    const containing = (element: { contentJson: Json }, id: string) => {
      const content = structuredClone(element.contentJson) as Record<string, { nodes: string[] }>;
      content.ROOT!.nodes.push('ref');
      return { ...content, ref: reference('ROOT', id) };
    };
    const save = (id: string, contentJson: Json) =>
      call('PUT', `/global-elements/${id}/draft`, { contentJson, baseVersion: 1 });

    const direct = await save(outer.id, containing(outer, outer.id));
    expect(direct.statusCode).toBe(422);
    expect(direct.json().error).toContain('cannot contain itself');

    expect((await save(outer.id, containing(outer, inner.id))).statusCode).toBe(200);
    expect((await save(inner.id, containing(inner, outer.id))).statusCode).toBe(422);
  });

  it('renders nested elements, and survives a circle in the database', async () => {
    const inner = await createElement('Deep inside');
    const outer = await createElement('Wrapper', { rootId: 'ref', nodes: { ref: reference('', inner.id) } });
    const page = await createPage(pageWith(outer.id));
    expect(await page.live()).toContain('Deep inside');

    const content = structuredClone(inner.contentJson) as Record<string, { nodes: string[] }>;
    content.ROOT!.nodes.push('back');
    await db.update(globalElements).set({ contentJson: { ...content, back: reference('ROOT', outer.id) } })
      .where(eq(globalElements.id, inner.id));

    expect(await page.live()).toContain('Deep inside');
  });

  it('lists where an element is used, and deletes it only after detaching', async () => {
    const { id } = await createElement('Footer note');
    const page = await createPage(pageWith(id));

    const list = (await call('GET', '/global-elements')).json().data.globalElements;
    expect(list.find((e: { id: string }) => e.id === id)).toMatchObject({ uses: 1, leftover: false });
    expect((await call('GET', `/global-elements/${id}/uses`)).json().data.pages).toEqual([
      expect.objectContaining({ id: page.id }),
    ]);
    expect((await call('DELETE', `/global-elements/${id}`)).statusCode).toBe(409);

    const deleted = await call('DELETE', `/global-elements/${id}?detach=true`);
    expect(deleted.statusCode, deleted.body).toBe(200);

    const content = (await stored(page.id)).contentJson as Record<string, ReturnType<typeof node>>;
    const [copy] = content.ROOT!.nodes;
    expect(content[copy!]!.type.resolvedName).toBe('Heading');
    expect(content.ref0).toBeUndefined();
    expect(await page.live()).toContain('Footer note');
    expect((await call('GET', `/global-elements/${id}`)).statusCode).toBe(404);
  });

  it('leaves a detached copy alone when the element changes', async () => {
    const { id } = await createElement('Original');
    const page = await createPage(pageWith(id));
    const other = await createPage(pageWith(id));
    // What "Detach" in the builder saves: the element's heading in place of the reference
    const copy = { ROOT: node('Container', undefined, {}, ['own']), own: { ...heading('Original').nodes.head, parent: 'ROOT' } };
    await call('PUT', `/pages/${page.id}/draft`, { contentJson: copy, baseVersion: 1 });
    await call('POST', `/pages/${page.id}/publish`);

    await editElement(id, 'Changed');
    await call('POST', `/global-elements/${id}/publish`);

    expect(await page.live()).toContain('Original');
    expect(await other.live()).toContain('Changed');
  });

  it('lets a user without code.write detach an element that holds code', async () => {
    const block = { rootId: 'code', nodes: { code: node('HTMLBlock', undefined, { html: '<p>widget</p>' }) } };
    const { id } = await createElement('Widget', block);
    const page = await createPage(pageWith(id));
    const copy = { ROOT: node('Container', undefined, {}, ['own']), own: { ...block.nodes.code, parent: 'ROOT' } };

    const saved = await call('PUT', `/pages/${page.id}/draft`, { contentJson: copy, baseVersion: 1 }, editor);

    expect(saved.statusCode, saved.body).toBe(200);
  });

  it('runs no code of an element inside the admin', async () => {
    const block = {
      rootId: 'code',
      nodes: { code: node('HTMLBlock', undefined, { html: '<img src=x onerror=alert(1)>', javascript: 'alert(2)', css: 'body{}' }) },
    };
    const { id } = await createElement('Scripted', block);

    const { html } = (await call('GET', `/global-elements/${id}/render`)).json().data;

    expect(html).not.toMatch(/onerror|alert|<script|<style/);
  });

  it('shows what an earlier version left behind, and removes its marks on request', async () => {
    const id = randomUUID();
    await db.insert(globalElements).values({
      id, title: 'Leftover', contentJson: node('Section', 'ROOT', {}, ['gone']), createdBy: owner.user.id,
    });
    const marked = { ...node('Div', 'ROOT'), custom: { globalElementId: id, globalElementName: 'Leftover' } };
    const page = await createPage({ ROOT: node('Container', undefined, {}, ['a']), a: marked });

    const list = (await call('GET', '/global-elements')).json().data.globalElements;
    expect(list.find((e: { id: string }) => e.id === id)).toMatchObject({ uses: 1, leftover: true });
    expect((await call('DELETE', `/global-elements/${id}`)).statusCode).toBe(409);
    expect((await call('DELETE', `/global-elements/${id}?detach=true`)).statusCode).toBe(200);

    const content = (await stored(page.id)).contentJson as Record<string, { custom: Json }>;
    expect(content.a!.custom).toEqual({});
  });
});
