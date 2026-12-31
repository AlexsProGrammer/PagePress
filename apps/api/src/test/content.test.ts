// Content types and their entries

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'crypto';
import { eq } from 'drizzle-orm';
import { db } from '../lib/db.js';
import { entries, entryIndex, entryRelations, roles, users } from '../lib/schema.js';
import { listEntries, rebuildIndex } from '../lib/entries.js';
import { getType, definePluginType } from '../lib/content-types.js';
import { createTestApp, loginAs, type TestSession } from './helpers.js';

let app: FastifyInstance;
let owner: TestSession;

beforeAll(async () => {
  app = await createTestApp();
  owner = await loginAs(app, 'super_admin');
});

afterAll(async () => {
  await app.close();
});

const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object, session = owner) =>
  app.inject({ method, url: `/pp-admin/api${url}`, cookies: session.cookies, ...(payload ? { payload } : {}) });

async function ok(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object, session = owner) {
  const response = await call(method, url, payload, session);
  expect(response.statusCode, response.body).toBeLessThan(300);
  return response.json().data;
}

const field = (key: string, type: string, extra: object = {}) => ({ id: `f-${key}`, key, type, label: key.toUpperCase(), ...extra });

const ALL_FIELDS = [
  field('text', 'text'), field('long', 'longtext'), field('rich', 'richtext'), field('price', 'number'),
  field('sale', 'switch'), field('day', 'date'),
  field('size', 'select', { options: [{ value: 's', label: 'Small' }, { value: 'l', label: 'Large' }] }),
  field('tags', 'select', { multiple: true, options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] }),
  field('colour', 'colour'), field('link', 'link'), field('image', 'image'), field('gallery', 'gallery'), field('file', 'file'),
  field('rows', 'repeater', { fields: [field('name', 'text'), field('count', 'number')] }),
  field('seo', 'group', { fields: [field('note', 'text')] }),
];

const ALL_VALUES = {
  text: 'Hello', long: 'Two\nlines', rich: '<p>Rich <strong>text</strong></p>', price: 12.5, sale: true, day: '2027-03-28',
  size: 'l', tags: ['a', 'b'], colour: '#336699', link: { url: 'https://example.test', label: 'Go', newTab: true },
  image: '/uploads/a.png', gallery: ['/uploads/a.png', '/uploads/b.png'], file: '/uploads/a.pdf',
  rows: [{ name: 'one', count: 1 }, { name: 'two', count: 2 }], seo: { note: 'n' },
};

describe('content types', () => {
  it('saves every field type and reads it back unchanged', async () => {
    await ok('POST', '/content-types', {
      slug: 'product', name: 'Products',
      fields: [...ALL_FIELDS, field('related', 'relation', { target: 'product', multiple: true })],
    });
    const first = (await ok('POST', '/entries', { type: 'product', title: 'First', data: ALL_VALUES, published: true })).entry;
    const second = (await ok('POST', '/entries', { type: 'product', title: 'Second', data: { related: [first.id] } })).entry;

    expect((await ok('GET', `/entries/${first.id}`)).entry.data).toEqual(ALL_VALUES);
    const loaded = (await ok('GET', `/entries/${second.id}`)).entry;
    expect(loaded.data.related).toEqual([first.id]);
    expect(loaded.relations).toMatchObject([{ id: first.id, title: 'First' }]);

    expect(first.path).toBe('/product/first');
    const html = (await app.inject({ url: '/product/first' })).body;
    expect(html).toContain('Rich <strong>text</strong>');
    expect(html).toContain('Large');
  });

  it('refuses values that do not fit, and unsafe ones', async () => {
    for (const data of [
      { price: 'x' }, { day: '2027-02-30' }, { size: 'xl' }, { colour: 'red' }, { link: { url: 'javascript:alert(1)' } },
      { image: 'javascript:alert(1)' }, { related: ['missing'] },
    ]) {
      expect((await call('POST', '/entries', { type: 'product', title: 'Bad', data })).statusCode, JSON.stringify(data)).toBe(400);
    }
    const { entry } = await ok('POST', '/entries', { type: 'product', title: 'Script', data: { rich: '<p>a</p><script>alert(1)</script>' } });
    expect(entry.data.rich).toBe('<p>a</p>');
  });

  it('keeps drafts, asks for required values when publishing, and notices a conflict', async () => {
    await ok('POST', '/content-types', { slug: 'job', name: 'Jobs', fields: [field('company', 'text', { required: true })] });
    const { entry } = await ok('POST', '/entries', { type: 'job', title: 'Baker' });
    expect((await call('POST', `/entries/${entry.id}/publish`, {})).statusCode).toBe(400);

    const saved = (await ok('PUT', `/entries/${entry.id}`, { data: { company: 'Bread' }, baseVersion: 1 })).entry;
    expect(saved.version).toBe(2);
    expect((await call('PUT', `/entries/${entry.id}`, { data: { company: 'Other' }, baseVersion: 1 })).statusCode).toBe(409);
    await ok('POST', `/entries/${entry.id}/publish`, {});
    await ok('PUT', `/entries/${entry.id}`, { data: { company: 'Cake' }, baseVersion: 2 });
    expect((await app.inject({ url: '/job/baker' })).body).toContain('Bread');

    const revisions = (await ok('GET', `/entries/${entry.id}/revisions`)).revisions;
    const published = revisions.find((r: { kind: string }) => r.kind === 'publish');
    await ok('POST', `/entries/${entry.id}/discard-draft`, {});
    expect((await ok('GET', `/entries/${entry.id}`)).entry.data).toEqual({ company: 'Bread' });
    await ok('POST', `/entries/${entry.id}/revisions/${published.id}/restore`, {});
  });

  it('redirects the old address when the slug or the base changes, and lists entries in the sitemap', async () => {
    await ok('PUT', '/settings', { siteUrl: 'https://site.example' });
    const { entry } = await ok('POST', '/entries', { type: 'job', title: 'Cook', data: { company: 'x' }, published: true });
    await ok('PUT', `/entries/${entry.id}`, { slug: 'chef' });
    expect((await app.inject({ url: '/job/cook' })).headers.location).toBe('/job/chef');
    const type = await getType('job');
    await ok('PUT', '/content-types/job', { settings: { ...type.settings, basePath: '/careers' } });
    expect((await app.inject({ url: '/job/chef' })).headers.location).toBe('/careers/chef');
    expect((await app.inject({ url: '/sitemap.xml' })).body).toContain('https://site.example/careers/chef');
    expect((await call('PUT', '/content-types/job', { settings: { ...type.settings, basePath: '/product' } })).statusCode).toBe(409);
  });

  it('renames, converts and removes fields without losing data', async () => {
    await ok('POST', '/content-types', { slug: 'thing', name: 'Things', fields: [field('amount', 'text'), field('gone', 'text')] });
    const { entry } = await ok('POST', '/entries', { type: 'thing', title: 'T', data: { amount: '12', gone: 'kept' } });

    // Renamed and converted
    const renamed = [{ ...field('total', 'number'), id: 'f-amount' }, field('gone', 'text')];
    await ok('PUT', '/content-types/thing', { fields: renamed });
    expect((await ok('GET', `/entries/${entry.id}`)).entry.data).toEqual({ total: 12, gone: 'kept' });

    // Removing asks first, and keeps the data until the type is cleaned
    const fields = [renamed[0]];
    const asked = await call('PUT', '/content-types/thing', { fields });
    expect(asked.statusCode).toBe(409);
    expect(asked.json().details.preview.removed).toMatchObject([{ key: 'gone', entries: 1 }]);
    await ok('PUT', '/content-types/thing', { fields, confirmRemove: true });
    await ok('PUT', `/entries/${entry.id}`, { data: { total: 13 }, baseVersion: (await ok('GET', `/entries/${entry.id}`)).entry.version });
    expect((await ok('GET', `/entries/${entry.id}`)).entry.data).toEqual({ total: 13, gone: 'kept' });
    await ok('POST', '/content-types/thing/clean', {});
    expect((await ok('GET', `/entries/${entry.id}`)).entry.data).toEqual({ total: 13 });

    // A value that cannot be converted stops the change
    await ok('PUT', '/content-types/thing', { fields: [{ ...field('total', 'text'), id: 'f-amount' }] });
    const current = (await ok('GET', `/entries/${entry.id}`)).entry;
    await ok('PUT', `/entries/${entry.id}`, { data: { total: 'many' }, baseVersion: current.version });
    const failed = await call('PUT', '/content-types/thing', { fields: [{ ...field('total', 'number'), id: 'f-amount' }] });
    expect(failed.statusCode).toBe(409);
    const { preview } = await ok('POST', '/content-types/thing/preview', { fields: [{ ...field('total', 'number'), id: 'f-amount' }] });
    expect(preview.converted).toMatchObject([{ failed: 1 }]);
  });

  it('exports a definition that can be imported again', async () => {
    const { definition } = await ok('GET', '/content-types/product/export');
    expect((await call('POST', '/content-types/import', definition)).statusCode).toBe(409);
    const { type } = await ok('POST', '/content-types/import', { ...definition, slug: 'copy', settings: { ...definition.settings, basePath: '/copies' } });
    expect(type.fields).toEqual(definition.fields);
  });

  it('keeps the fields of a plugin and the ones users added', async () => {
    const definition = { slug: 'review', name: 'Reviews', fields: [field('stars', 'number')] };
    const type = await definePluginType('reviews', definition);
    await ok('PUT', '/content-types/review', { fields: [...type.fields, field('mine', 'text')] });
    expect((await call('PUT', '/content-types/review', { fields: [field('mine', 'text')], confirmRemove: true })).statusCode).toBe(403);
    expect((await call('DELETE', '/content-types/review')).statusCode).toBe(403);
    const again = await definePluginType('reviews', definition);
    expect(again.fields.map((f) => f.key)).toEqual(['stars', 'mine']);
  });

  it('gives entries categories of their type only', async () => {
    const { taxonomy } = await ok('POST', '/content-types/taxonomies', { name: 'Topics' });
    const { term } = await ok('POST', `/content-types/taxonomies/${taxonomy.id}/terms`, { name: 'News' });
    expect((await call('POST', '/entries', { type: 'post', title: 'No', termIds: [term.id] })).statusCode).toBe(400);
    const type = await getType('post');
    await ok('PUT', '/content-types/post', { settings: { ...type.settings, taxonomies: ['topics'] } });
    const { entry } = await ok('POST', '/entries', { type: 'post', title: 'Yes', termIds: [term.id] });
    expect(entry.termIds).toEqual([term.id]);
    expect((await ok('GET', `/entries?type=post&term=${term.id}`)).entries).toHaveLength(1);
  });

  it('leaves no broken references when an entry is deleted', async () => {
    const target = (await ok('POST', '/entries', { type: 'product', title: 'Target' })).entry;
    const source = (await ok('POST', '/entries', { type: 'product', title: 'Source', data: { related: [target.id] }, published: true })).entry;
    await ok('DELETE', `/entries/${target.id}`);
    expect((await app.inject({ url: '/product/source' })).body).not.toContain('Target');
    await ok('POST', '/trash/purge', { items: [{ id: target.id, kind: 'entry' }] });

    expect((await ok('GET', `/entries/${source.id}`)).entry.data.related ?? []).toEqual([]);
    expect(await db.select().from(entryRelations).where(eq(entryRelations.toId, target.id))).toEqual([]);
    expect(await db.select().from(entryIndex).where(eq(entryIndex.entryId, target.id))).toEqual([]);
  });

  it('restores from the trash with the same address', async () => {
    const { entry } = await ok('POST', '/entries', { type: 'product', title: 'Back', published: true });
    await ok('DELETE', `/entries/${entry.id}`);
    expect((await app.inject({ url: '/product/back' })).statusCode).toBe(404);
    expect((await ok('GET', '/trash')).items).toContainEqual(expect.objectContaining({ id: entry.id, kind: 'entry' }));
    await ok('POST', '/trash/restore', { items: [{ id: entry.id, kind: 'entry' }] });
    expect((await app.inject({ url: '/product/back' })).statusCode).toBe(200);
  });

  it('shows a role with rights on jobs no projects', async () => {
    await ok('POST', '/content-types', { slug: 'project', name: 'Projects' });
    const project = (await ok('POST', '/entries', { type: 'project', title: 'Secret plan' })).entry;
    const groups = (await ok('GET', '/roles/plugin-permissions')).groups;
    expect(groups.map((group: { label: string }) => group.label)).toContain('Content: Projects');

    const roleId = randomUUID();
    await db.insert(roles).values({
      id: roleId, name: 'Recruiter',
      permissions: { 'content.job.read': true, 'content.job.create': true, 'content.job.update': true },
    });
    const recruiter = await loginAs(app, 'viewer');
    await db.update(users).set({ roleId }).where(eq(users.id, recruiter.user.id));

    expect((await call('GET', '/entries?type=job', undefined, recruiter)).statusCode).toBe(200);
    expect((await call('GET', '/entries?type=project', undefined, recruiter)).statusCode).toBe(403);
    for (const [method, url] of [
      ['GET', `/entries/${project.id}`], ['GET', `/entries/${project.id}/revisions`], ['GET', `/entries/${project.id}/preview`],
      ['DELETE', `/entries/${project.id}`], ['GET', '/content-types/project'], ['GET', `/theme/page/${project.id}`],
    ] as const) {
      expect((await call(method, url, undefined, recruiter)).statusCode, url).toBe(403);
    }
    expect((await call('PUT', `/entries/${project.id}`, { title: 'x' }, recruiter)).statusCode).toBe(403);
    expect((await call('POST', '/entries', { type: 'job', title: 'Live', published: true }, recruiter)).statusCode).toBe(403);
    const types = (await ok('GET', '/content-types', undefined, recruiter)).types;
    expect(types.map((type: { slug: string }) => type.slug)).toEqual(['job']);
    expect((await ok('GET', '/search?q=Secret', undefined, recruiter)).results).toEqual([]);
  });

  it('filters and sorts 10,000 entries by a number in less than 50 ms', async () => {
    await ok('POST', '/content-types', { slug: 'item', name: 'Items', fields: [field('price', 'number')] });
    const type = await getType('item');
    const rows = Array.from({ length: 10_000 }, (_, i) => ({
      id: `item-${i}`, typeId: type.id, title: `Item ${i}`, slug: `item-${i}`, data: { price: (i * 7919) % 10_000 }, authorId: owner.user.id,
    }));
    for (let i = 0; i < rows.length; i += 1000) await db.insert(entries).values(rows.slice(i, i + 1000));
    for (let i = 0; i < rows.length; i += 1000) {
      await db.insert(entryIndex).values(rows.slice(i, i + 1000).map((row) => ({ entryId: row.id, field: 'price', numberValue: row.data.price })));
    }
    const query = { page: 1, limit: 20, sortBy: 'price', sortOrder: 'asc' as const, filters: [{ field: 'price', op: 'gte' as const, value: '5000' }] };
    await listEntries(type, query);
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      const start = performance.now();
      const result = await listEntries(type, query);
      times.push(performance.now() - start);
      expect(result.entries[0]!.data.price).toBe(5000);
      expect(result.pagination.total).toBe(5000);
    }
    expect(Math.min(...times)).toBeLessThan(50);
  }, 30_000);

  it('rebuilds the index from the entries', async () => {
    await db.delete(entryIndex);
    await rebuildIndex();
    expect((await ok('GET', '/entries?type=job&filter=company:eq:Bread')).entries.length).toBeGreaterThan(0);
  }, 60_000);
});
