// Query loops, templates per type, archives and search

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { chooseTemplate, type TemplateCandidate, type TemplateTarget } from '@pagepress/types';
import { createClient } from '@libsql/client';
import { getClient } from '../lib/db.js';
import { createTestApp, loginAs, type TestSession } from './helpers.js';

let app: FastifyInstance;
let owner: TestSession;

async function api(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object, session = owner) {
  const response = await app.inject({ method, url: `/pp-admin/api${url}`, cookies: session.cookies, ...(payload ? { payload } : {}) });
  expect(response.statusCode, response.body).toBeLessThan(300);
  return response.json().data;
}

const visit = (url: string) => app.inject({ url });

type Spec = [string, string, object, Spec[]?];
function tree(specs: Spec[]) {
  const nodes: Record<string, object> = {};
  const add = ([id, type, props, children = []]: Spec, parent?: string): string => {
    nodes[id] = { parent, type: { resolvedName: type }, props, displayName: type, custom: {}, hidden: false, linkedNodes: {}, nodes: children.map((child) => add(child, id)) };
    return id;
  };
  add(['ROOT', 'Container', {}, specs]);
  return nodes;
}

const bound = (field: string) => ({ field, fallback: '' });
const card = (extra: Spec[] = []): Spec => ['card', 'Div', {}, [
  ['name', 'Heading', { level: 3, dynamicBindings: { text: bound('item.title'), linkUrl: bound('item.url') } }],
  ['photo', 'Image', { src: '', dynamicBindings: { src: bound('item.photo') } }],
  ['writer', 'Text', { dynamicBindings: { text: bound('item.author.name') } }],
  ...extra,
]];
const loop = (props: object, children: Spec[] = [card()]): Spec => ['loop', 'QueryLoop', { source: 'type', type: 'project', ...props }, children];

async function page(slug: string, content: Spec[]) {
  return (await api('POST', '/pages', { title: slug, slug, published: true, contentJson: tree(content) })).page;
}

const field = (key: string, type: string, extra: object = {}) => ({ id: `f-${key}`, key, type, label: key, ...extra });
const ids: string[] = [];
let client: { id: string };

beforeAll(async () => {
  app = await createTestApp();
  owner = await loginAs(app, 'super_admin');
  await api('PUT', '/settings', { siteUrl: 'https://site.test' });
  await api('POST', '/content-types', { slug: 'client', name: 'Clients', fields: [field('city', 'text')] });
  await api('POST', '/content-types', {
    slug: 'project', name: 'Projects',
    fields: [field('photo', 'image'), field('price', 'number'), field('body', 'richtext'), field('client', 'relation', { target: 'client' })],
  });
  client = (await api('POST', '/entries', { type: 'client', title: 'Acme', data: { city: 'Berlin' }, published: true })).entry;
  for (let n = 1; n <= 50; n++) {
    const number = String(n).padStart(2, '0');
    ids.push((await api('POST', '/entries', {
      type: 'project', title: `Project ${number}`, published: true,
      data: { photo: `/uploads/${number}.png`, price: n, body: `<p>Body of ${number}</p>`, client: [client.id] },
    })).entry.id);
  }
  await api('POST', '/entries', { type: 'project', title: 'Secret draft', data: { body: '<p>unpublishedword</p>' } });
}, 60_000);

afterAll(async () => {
  await app.close();
});

const titles = (html: string) => [...html.matchAll(/Project (\d\d)</g)].map((match) => Number(match[1]));

describe('query loop', () => {
  it('shows 12 per page with canonical addresses, and 404 past the last page', async () => {
    await page('work', [loop({ limit: 12, pagination: 'numbers', sortBy: 'price', sortOrder: 'asc' })]);
    const first = await visit('/work');
    expect(titles(first.body)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(first.body).toContain('<link rel="canonical" href="https://site.test/work" />');
    const second = await visit('/work?page=2');
    expect(titles(second.body)[0]).toBe(13);
    expect(second.body).toContain('<link rel="canonical" href="https://site.test/work?page=2" />');
    expect(titles((await visit('/work?page=5')).body)).toEqual([49, 50]);
    expect((await visit('/work?page=6')).statusCode).toBe(404);
  });

  it('writes the CSS of the design once and keeps IDs unique', async () => {
    const { body } = await visit('/work');
    const all = [...body.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]);
    expect(new Set(all).size).toBe(all.length);
    expect(body.match(/\.pp-l-name\.pp-l-name \{/g)).toHaveLength(1);
    expect(body).toContain('href="/project/project-01"');
  });

  it('filters, skips, shows "no results" and follows the choices of the visitor', async () => {
    await page('cheap', [loop({ limit: 3, skip: 1, sortBy: 'price', sortOrder: 'asc', filters: [{ field: 'price', op: 'lte', value: '5' }] })]);
    expect(titles((await visit('/cheap')).body)).toEqual([2, 3, 4]);

    await page('none', [loop({ filters: [{ field: 'price', op: 'gte', value: '999' }] }, [
      card(), ['empty', 'NoResults', {}, [['empty-text', 'Text', { text: 'Nothing here' }]]],
    ])]);
    expect((await visit('/none')).body).toContain('Nothing here');
    expect((await visit('/cheap')).body).not.toContain('Nothing here');

    await page('choose', [['filter', 'QueryFilter', { type: 'project', rangeField: 'price', sortFields: 'price' }],
      loop({ filterable: true, sortBy: 'price', sortOrder: 'asc' })]);
    expect(titles((await visit('/choose?min_price=48&sort=price%3Adesc')).body)).toEqual([50, 49, 48]);
    expect((await visit('/choose')).body).toContain('name="min_price"');
  });

  it('gives relations to the design and limits loops to three levels', async () => {
    await page('nested', [loop({ limit: 1 }, [['c', 'Text', { dynamicBindings: { text: bound('item.client.title') } }],
      ['l2', 'QueryLoop', { type: 'client' }, [['l3', 'QueryLoop', { type: 'client' }, [['l4', 'QueryLoop', { type: 'client' }, [
        ['deep', 'Text', { text: 'too deep' }],
      ]]]]]]],
    )]);
    const { body } = await visit('/nested');
    expect(body).toContain('Acme');
    expect(body).not.toContain('too deep');
  });

  it('needs fewer than 10 queries for 24 entries with images, authors and relations', async () => {
    await page('many', [loop({ limit: 24 }, [card([['c', 'Text', { dynamicBindings: { text: bound('item.client.title') } }]])])]);
    await visit('/many');
    const db = getClient() as ReturnType<typeof createClient>;
    const { execute, batch } = db;
    const queries: unknown[] = [];
    db.execute = ((...args: Parameters<typeof execute>) => { queries.push(args[0]); return execute.apply(db, args); }) as typeof execute;
    db.batch = ((...args: Parameters<typeof batch>) => { queries.push(args[0]); return batch.apply(db, args); }) as typeof batch;
    try {
      const { body } = await visit('/many');
      expect(titles(body)).toHaveLength(24);
    } finally {
      db.execute = execute;
      db.batch = batch;
    }
    expect(queries.length, JSON.stringify(queries.map((query) => (query as { sql?: string }).sql?.slice(0, 90)))).toBeLessThan(10);
  });
});

describe('templates', () => {
  const at = (conditions: object | null, id: string, createdAt = 1): TemplateCandidate =>
    ({ id, title: id, conditions: conditions as TemplateCandidate['conditions'], createdAt });
  const include = (...rules: object[]) => ({ include: rules, exclude: [] });
  const target: TemplateTarget = { kind: 'entry', id: 'e1', type: 'project', termIds: ['t1'] };
  const site = at(null, 'site');
  const type = at(include({ kind: 'type', type: 'project' }), 'type');
  const term = at(include({ kind: 'term', termId: 't1' }), 'term');
  const one = at(include({ kind: 'entries', ids: ['e1'] }), 'one');

  it.each([
    ['the whole site', [site], 'site'],
    ['a type over the site', [site, type], 'type'],
    ['a category over a type', [type, term, site], 'term'],
    ['certain entries over all', [term, one, type], 'one'],
    ['another type', [at(include({ kind: 'type', type: 'client' }), 'x'), site], 'site'],
    ['except', [at({ include: [{ kind: 'type', type: 'project' }], exclude: [{ kind: 'entries', ids: ['e1'] }] }, 'x'), site], 'site'],
    ['the newest of equals', [at(null, 'old', 1), at(null, 'new', 2)], 'new'],
    ['none', [at(include({ kind: 'term', termId: 'other' }), 'x')], undefined],
  ])('chooses %s', (_name, candidates, winner) => {
    expect(chooseTemplate(candidates, target).winner?.id).toBe(winner);
  });

  it('shows an entry with its own design, else the best template, else the standard view', async () => {
    const path = '/project/project-07';
    expect((await visit(path)).body).toContain('class="pp-entry"');

    const make = (title: string, templateType: string, content: Spec[], conditions?: object) =>
      api('POST', '/templates', { title, templateType, published: true, contentJson: tree(content), conditions: conditions ?? null });
    await make('All projects', 'single', [
      ['t', 'Heading', { dynamicBindings: { text: bound('item.title') } }], ['b', 'EntryContent', {}],
    ], include({ kind: 'type', type: 'project' }));
    const html = (await visit(path)).body;
    expect(html).not.toContain('class="pp-entry"');
    expect(html).toContain('Body of 07');
    expect(html).toContain('Project 07');

    await make('Special', 'single', [['s', 'Text', { text: 'special design' }]], include({ kind: 'entries', ids: [ids[7]] }));
    expect((await visit('/project/project-08')).body).toContain('special design');
    expect((await visit(path)).body).not.toContain('special design');

    await make('Site header', 'header', [['h', 'Text', { text: 'everywhere-header' }]]);
    await make('Project header', 'header', [['h', 'Text', { text: 'project-header' }]], include({ kind: 'type', type: 'project' }));
    expect((await visit(path)).body).toContain('project-header');
    expect((await visit('/work')).body).toContain('everywhere-header');

    const { choices } = await api('GET', `/templates/resolve?id=${ids[0]}`);
    expect(choices.header.winner).toMatchObject({ title: 'Project header', reason: 'Applies to the content type' });
  });
});

describe('archives, search and feed', () => {
  it('has an archive per type with pages and a category page', async () => {
    const archive = await visit('/project');
    expect(archive.statusCode).toBe(200);
    expect(archive.body).toContain('?page=2');
    expect((await visit('/project?page=99')).statusCode).toBe(404);

    const { taxonomy } = await api('POST', '/content-types/taxonomies', { name: 'Kind' });
    const { term } = await api('POST', `/content-types/taxonomies/${taxonomy.id}/terms`, { name: 'Wood' });
    await api('PUT', '/content-types/post', { settings: { public: true, builder: true, taxonomies: ['kind'] } });
    await api('POST', '/entries', { type: 'post', title: 'Oak news', published: true, termIds: [term.id] });
    await api('POST', '/entries', { type: 'post', title: 'Other news', published: true });
    await api('POST', '/entries', { type: 'post', title: 'Hidden draft', termIds: [term.id] });
    const category = await visit('/blog/kind/wood');
    expect(category.statusCode).toBe(200);
    expect(category.body).toContain('Oak news');
    expect(category.body).not.toContain('Other news');
    expect(category.body).not.toContain('Hidden draft');
    expect((await visit('/blog/kind/stone')).statusCode).toBe(404);
    expect((await visit('/sitemap.xml')).body).toContain('https://site.test/blog/kind/wood');
  });

  it('never shows drafts to guests in loops, archives, search or the feed', async () => {
    const feed = await visit('/blog/feed.xml');
    expect(feed.headers['content-type']).toContain('application/rss+xml');
    expect(feed.body).toContain('Oak news');
    expect(feed.body).not.toContain('Hidden draft');
    for (const url of ['/work?page=5', '/project', '/blog', '/search?q=unpublishedword', '/search?q=secret']) {
      expect((await visit(url)).body, url).not.toContain('Secret draft');
    }

    // A draft of a published entry is not found either
    const id = ids[2]!;
    const { entry } = await api('GET', `/entries/${id}`);
    await api('PUT', `/entries/${id}`, { data: { ...entry.data, body: '<p>draftonlyword</p>', price: 1000 }, baseVersion: entry.version });
    expect((await visit('/search?q=draftonlyword')).body).not.toContain('Project 03');
    expect((await visit('/choose?min_price=999')).body).not.toContain('Project 03');
  });

  it('finds published titles and texts', async () => {
    const found = await visit('/search?q=oak');
    expect(found.body).toContain('Oak news');
    expect(found.body).toContain('noindex');
    expect((await visit('/search?q=Body+of+09')).body).toContain('Project 09');
    expect((await visit('/search?q=%22%29+OR+*')).statusCode).toBe(200);
    await api('DELETE', `/entries/${ids[8]}`);
    expect((await visit('/search?q=Body+of+09')).body).not.toContain('Project 09');
  });
});

describe('builder', () => {
  it('gives the canvas the items and the other results, only of types the user may read', async () => {
    const content = tree([loop({ limit: 2, sortBy: 'price', sortOrder: 'asc' })]);
    const data = await api('POST', '/query/preview', { content });
    expect(data.items.map((item: { title: string }) => item.title)).toEqual(['Project 01', 'Project 02']);
    expect(data.html).toContain('Project 02');
    expect(data.html).not.toContain('Project 01<');

    const viewer = await loginAs(app, 'viewer');
    const refused = await app.inject({ method: 'POST', url: '/pp-admin/api/query/preview', cookies: viewer.cookies, payload: { content } });
    expect(refused.statusCode).toBe(403);
  });
});
