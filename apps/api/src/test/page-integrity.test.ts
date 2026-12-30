import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'fs';
import { randomUUID } from 'crypto';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createTestApp, loginAs, type TestSession } from './helpers.js';
import { db } from '../lib/db.js';
import { pages } from '../lib/schema.js';
import { repairPages } from '../scripts/repair-pages.js';

const node = (parent: string | undefined, nodes: string[] = []) => ({
  type: { resolvedName: 'Container' }, props: {}, parent, nodes, linkedNodes: {},
});
const valid = { ROOT: node(undefined, ['a']), a: node('ROOT') };
const broken = { ROOT: node(undefined, ['a', 'a']), a: node('ROOT') };
const validTree = { rootId: 'r', nodes: { r: node(undefined, ['a']), a: node('r') } };
const brokenTree = { rootId: 'r', nodes: { r: node(undefined, ['a', 'a']), a: node('r') } };

describe('page integrity', () => {
  let app: FastifyInstance;
  let owner: TestSession;

  beforeAll(async () => {
    app = await createTestApp();
    owner = await loginAs(app, 'super_admin');
  });

  afterAll(async () => {
    await app.close();
  });

  const api = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: Record<string, unknown>) =>
    app.inject({ method, url: `/pp-admin/api${url}`, cookies: owner.cookies, payload });

  it.each([
    ['/pages', { title: 'x', contentJson: broken }],
    ['/templates', { title: 'x', contentJson: broken }],
    ['/section-templates', { name: 'x', contentJson: brokenTree }],
    ['/section-templates/import', { templates: [{ name: 'ok', contentJson: validTree }, { name: 'x', contentJson: brokenTree }] }],
    ['/global-elements', { name: 'x', tree: brokenTree }],
  ])('rejects a damaged tree on POST %s', async (url, payload) => {
    const response = await api('POST', url, payload);
    expect(response.statusCode).toBe(422);
    expect(response.json().error).toContain('"a" is listed more than once');
    expect(response.json().details).toHaveLength(1);
  });

  it('rejects a damaged tree on update and keeps the stored content', async () => {
    for (const [url, body, key] of [
      ['/pages', { title: 'p', contentJson: valid }, 'page'],
      ['/templates', { title: 't', contentJson: valid }, 'template'],
      ['/section-templates', { name: 's', contentJson: validTree }, 'sectionTemplate'],
      ['/global-elements', { name: 'g', tree: validTree }, 'globalElement'],
    ] as const) {
      const created = (await api('POST', url, body)).json().data[key];
      const stored = async () => (await api('GET', `${url}/${created.id}`)).json().data[key].contentJson;
      const before = await stored();
      // Pages, templates and global elements save their content as a draft
      const draftUrl = key === 'page' || key === 'template' ? '/pages' : url;
      const save = key === 'sectionTemplate'
        ? api('PUT', `${url}/${created.id}`, { contentJson: brokenTree })
        : api('PUT', `${draftUrl}/${created.id}/draft`, { contentJson: broken, baseVersion: 1 });
      expect((await save).statusCode, url).toBe(422);
      expect(await stored(), url).toEqual(before);
    }
  });

  it('repairs stored pages only with write, after saving the old content', async () => {
    const id = randomUUID();
    await db.insert(pages).values({ id, title: 'Damaged', slug: 'damaged', contentJson: broken, authorId: owner.user.id });
    const stored = async () => (await db.select().from(pages).where(eq(pages.id, id)))[0]!.contentJson;

    expect((await api('POST', `/pages/${id}/duplicate`)).statusCode).toBe(422);

    const dryRun = await repairPages();
    expect(dryRun.repairable.map((f) => f.id)).toEqual([id]);
    expect(dryRun.backupFile).toBeUndefined();
    expect(await stored()).toEqual(broken);

    const written = await repairPages({ write: true });
    expect(JSON.parse(readFileSync(written.backupFile!, 'utf8'))[0]).toMatchObject({ id, contentJson: JSON.parse(JSON.stringify(broken)) });
    expect(await stored()).toEqual(valid);
    expect((await repairPages()).repairable).toEqual([]);
  });
});

describe('old element settings', () => {
  it('moves "elementMetadata" to "metadata" once, keeping newer values', async () => {
    const app = await createTestApp();
    const owner = await loginAs(app, 'super_admin');
    const id = randomUUID();
    const old = {
      ROOT: node(undefined, ['a']),
      a: {
        ...node('ROOT'),
        props: { metadata: { customCSS: 'new' }, elementMetadata: { elementId: 'kept', customCSS: 'old' } },
      },
    };
    await db.insert(pages).values({ id, title: 'Old', slug: 'old-settings', contentJson: old, authorId: owner.user.id });
    const stored = async () => (await db.select().from(pages).where(eq(pages.id, id)))[0]!.contentJson as typeof old;

    expect((await repairPages()).repairable.map((f) => f.id)).toEqual([id]);
    expect(await stored()).toEqual(JSON.parse(JSON.stringify(old)));

    await repairPages({ write: true });
    expect((await stored()).a.props).toEqual({ metadata: { elementId: 'kept', customCSS: 'new' } });
    expect((await repairPages()).repairable).toEqual([]);
    await app.close();
  });
});
