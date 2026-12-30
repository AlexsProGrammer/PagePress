// What autosave needs from the API: large pages, repeated saves, unstored defaults

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createTestApp, loginAs, type TestSession } from './helpers.js';

type Json = Record<string, unknown>;

const content = (props: Json): Json => ({
  ROOT: { type: { resolvedName: 'Container' }, isCanvas: true, props: {}, nodes: ['head'], linkedNodes: {} },
  head: { type: { resolvedName: 'Heading' }, props, nodes: [], linkedNodes: {}, parent: 'ROOT' },
});

const MB = 1024 * 1024;

describe('autosave', () => {
  let app: FastifyInstance;
  let editor: TestSession;
  let count = 0;

  beforeAll(async () => {
    app = await createTestApp();
    editor = await loginAs(app, 'editor');
  });

  afterAll(async () => {
    await app.close();
  });

  const call = (method: 'POST' | 'PUT', url: string, payload: Json) =>
    app.inject({ method, url: `/pp-admin/api${url}`, cookies: editor.cookies, payload });

  async function createPage(props: Json = { text: 'Title', level: 1 }) {
    const slug = `autosave-${++count}`;
    const response = await call('POST', '/pages', { title: slug, slug, contentJson: content(props), published: true });
    return { id: response.json().data.page.id as string, slug };
  }

  const save = (id: string, text: string, baseVersion: number) =>
    call('PUT', `/pages/${id}/draft`, { contentJson: content({ text }), baseVersion });

  it('saves a page of 3 MB', async () => {
    const { id } = await createPage();
    const response = await save(id, 'x'.repeat(3 * MB), 1);
    expect(response.statusCode).toBe(200);
  });

  it('says why a page over 10 MB is refused', async () => {
    const { id } = await createPage();
    const response = await save(id, 'x'.repeat(11 * MB), 1);
    expect(response.statusCode).toBe(413);
    expect(response.json().error).toContain('at most 10 MB');
  });

  it('keeps the smaller limit on other routes', async () => {
    const response = await call('PUT', '/theme', { padding: 'x'.repeat(2 * MB) });
    expect(response.statusCode).toBe(413);
  });

  it('accepts the same save again when the first answer got lost', async () => {
    const { id } = await createPage();
    expect((await save(id, 'second', 1)).json().data.version).toBe(2);

    const again = await save(id, 'second', 1);
    expect(again.statusCode).toBe(200);
    expect(again.json().data).toEqual({ version: 2, hasDraft: true });
    // Different content on an old version is still a conflict
    expect((await save(id, 'third', 1)).statusCode).toBe(409);
  });

  it.each([
    [{ level: 1 }, 'font-size: var(--pp-font-size-h1)'],
    [{ level: 3 }, '--pp-font-size-h3: 24px'],
    [{ level: 1, fontSize: 48, fontSizeModified: true }, 'font-size: 48px'],
  ])('renders the heading size of %o', async (props, css) => {
    const { slug } = await createPage({ text: 'Title', advancedStyling: {}, ...props });
    expect((await app.inject({ url: `/${slug}` })).body).toContain(css);
  });
});
