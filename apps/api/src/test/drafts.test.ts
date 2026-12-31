// Drafts, publishing and revisions: working on a page never changes the live site

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createTestApp, loginAs, type TestSession } from './helpers.js';
import { db } from '../lib/db.js';
import { pageRevisions, roles, users } from '../lib/schema.js';
import { REVISIONS_KEPT } from '../lib/page-service.js';

type Json = Record<string, unknown>;

const content = (text: string): Json => ({
  ROOT: { type: { resolvedName: 'Container' }, isCanvas: true, props: {}, nodes: ['text'], linkedNodes: {} },
  text: { type: { resolvedName: 'Heading' }, props: { text, level: 'h1' }, nodes: [], linkedNodes: {}, parent: 'ROOT' },
});

describe('drafts, publishing and revisions', () => {
  let app: FastifyInstance;
  let editor: TestSession;
  let other: TestSession;
  let count = 0;

  beforeAll(async () => {
    app = await createTestApp();
    editor = await loginAs(app, 'editor');
    other = await loginAs(app, 'editor');
  });

  afterAll(async () => {
    await app.close();
  });

  const call = (session: TestSession, method: 'GET' | 'POST' | 'PUT', url: string, payload?: Json) =>
    app.inject({ method, url: `/pp-admin/api/pages${url}`, cookies: session.cookies, payload });

  const save = (session: TestSession, id: string, text: string, baseVersion: number, extra: Json = {}) =>
    call(session, 'PUT', `/${id}/draft`, { contentJson: content(text), baseVersion, ...extra });

  const stored = async (id: string) => (await call(editor, 'GET', `/${id}`)).json().data.page;
  const history = async (id: string) =>
    (await call(editor, 'GET', `/${id}/revisions`)).json().data.revisions as Array<{ id: string; kind: string; createdByUsername: string }>;
  const revisionText = async (id: string, revisionId: string) =>
    (await call(editor, 'GET', `/${id}/revisions/${revisionId}`)).json().data.revision.contentJson.text.props.text;

  async function createPage(text = 'first', published = true) {
    const slug = `draft-${++count}`;
    const response = await call(editor, 'POST', '', { title: slug, slug, contentJson: content(text), published });
    const live = async () => (await app.inject({ url: `/${slug}` })).body;
    return { id: response.json().data.page.id as string, slug, live };
  }

  it('does not change the public page until publish', async () => {
    const { id, live } = await createPage();

    const saved = await save(editor, id, 'second', 1);
    expect(saved.json().data).toEqual({ version: 2, hasDraft: true });
    expect(await live()).toContain('first');
    expect(await live()).not.toContain('>second<');

    expect((await call(editor, 'POST', `/${id}/publish`, { baseVersion: 2 })).statusCode).toBe(200);
    expect(await live()).toContain('>second<');
    expect(await stored(id)).toMatchObject({ draftJson: null, published: true });
  });

  it('refuses content on the ordinary page update', async () => {
    const { id } = await createPage();

    expect((await call(editor, 'PUT', `/${id}`, { contentJson: content('x') })).statusCode).toBe(400);
  });

  it('publishes the draft when the page is switched to published', async () => {
    const { id, live } = await createPage('first', false);
    await save(editor, id, 'second', 1);

    expect((await call(editor, 'PUT', `/${id}`, { published: true })).statusCode).toBe(200);

    expect(await live()).toContain('second');
  });

  it('keeps no draft when the content is the published one again', async () => {
    const { id } = await createPage();
    await save(editor, id, 'second', 1);

    const back = await save(editor, id, 'first', 2);

    expect(back.json().data).toEqual({ version: 3, hasDraft: false });
    expect((await stored(id)).draftJson).toBeNull();
  });

  it('lets a user without pages.publish save a draft, but not publish', async () => {
    const writer = await loginAs(app, 'viewer');
    await db.insert(roles).values({ id: 'writer', name: 'Writer', permissions: { 'pages.read': true, 'pages.update': true } });
    await db.update(users).set({ roleId: 'writer' }).where(eq(users.id, writer.user.id));
    const { id, live } = await createPage();

    expect((await save(writer, id, 'proposal', 1)).statusCode).toBe(200);
    expect((await call(writer, 'POST', `/${id}/publish`)).statusCode).toBe(403);
    expect((await call(writer, 'POST', `/${id}/unpublish`)).statusCode).toBe(403);
    expect(await live()).toContain('first');
  });

  it('answers 409 to the second save with the same version, and says who saved', async () => {
    const { id } = await createPage();
    expect((await save(editor, id, 'mine', 1)).statusCode).toBe(200);

    const second = await save(other, id, 'theirs', 1);

    expect(second.statusCode).toBe(409);
    expect(second.json().details).toMatchObject({ version: 2, savedBy: editor.user.username });
    expect(Date.parse(second.json().details.savedAt)).not.toBeNaN();
    expect((await stored(id)).draftJson.text.props.text).toBe('mine');
    expect((await call(other, 'POST', `/${id}/publish`, { baseVersion: 1 })).statusCode).toBe(409);
  });

  it('lets exactly one of two simultaneous saves win', async () => {
    const { id } = await createPage();

    const responses = await Promise.all([save(editor, id, 'a', 1), save(other, id, 'b', 1)]);

    expect(responses.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect((await stored(id)).version).toBe(2);
  });

  it('keeps the version that loses a conflict', async () => {
    const { id } = await createPage();
    await save(editor, id, 'theirs', 1);

    // "Keep mine": the draft that is replaced becomes a revision
    expect((await save(other, id, 'mine', 2, { keepReplaced: true })).statusCode).toBe(200);
    // "Load their version": the own content is sent to the history
    expect((await call(other, 'POST', `/${id}/revisions`, { contentJson: content('unsaved') })).statusCode).toBe(201);

    const texts = await Promise.all((await history(id)).map((r) => revisionText(id, r.id)));
    expect(texts).toEqual(expect.arrayContaining(['theirs', 'unsaved']));
    expect((await stored(id)).draftJson.text.props.text).toBe('mine');
  });

  it('restores into the draft, can undo that, and publishes the old version', async () => {
    const { id, live } = await createPage('old');
    await save(editor, id, 'new', 1);
    await call(editor, 'POST', `/${id}/publish`);
    await save(editor, id, 'unfinished', 2);
    const revisions = await history(id);
    const texts = await Promise.all(revisions.map((r) => revisionText(id, r.id)));
    const oldRevision = revisions[texts.indexOf('old')]!;

    const restored = await call(editor, 'POST', `/${id}/revisions/${oldRevision.id}/restore`, { baseVersion: 3 });
    expect(restored.statusCode).toBe(200);
    expect(await live()).toContain('new');

    const { replacedRevisionId } = restored.json().data;
    await call(editor, 'POST', `/${id}/revisions/${replacedRevisionId}/restore`);
    expect((await stored(id)).draftJson.text.props.text).toBe('unfinished');

    await call(editor, 'POST', `/${id}/revisions/${oldRevision.id}/restore`);
    await call(editor, 'POST', `/${id}/publish`);
    expect(await live()).toContain('old');
    expect(await live()).not.toContain('new');
  });

  it('discards the draft and keeps it in the history', async () => {
    const { id } = await createPage();
    await save(editor, id, 'thrown away', 1);

    expect((await call(editor, 'POST', `/${id}/discard-draft`, { baseVersion: 2 })).json().data.version).toBe(3);

    expect((await stored(id)).draftJson).toBeNull();
    const [latest] = await history(id);
    expect(latest!.kind).toBe('restore');
    expect(await revisionText(id, latest!.id)).toBe('thrown away');
  });

  it('writes at most one autosave revision per ten minutes and keeps a limited number', async () => {
    const { id } = await createPage();
    await save(editor, id, 'a', 1);
    await save(editor, id, 'b', 2);
    const autosaves = async () => (await history(id)).filter((r) => r.kind === 'autosave').length;
    expect(await autosaves()).toBe(1);

    const long = new Date(Date.now() - 60 * 60 * 1000);
    await db.insert(pageRevisions).values(Array.from({ length: REVISIONS_KEPT.autosave + 5 }, (_, i) => ({
      id: `old-${i}`, pageId: id, contentJson: content('x'), title: 't', kind: 'autosave' as const, createdAt: long,
    })));
    await db.update(pageRevisions).set({ createdAt: long }).where(eq(pageRevisions.pageId, id));
    await save(editor, id, 'c', 3);

    expect(await autosaves()).toBe(REVISIONS_KEPT.autosave);
  });

  it('previews the draft only for logged-in users, without caching or indexing', async () => {
    const { id } = await createPage();
    await save(editor, id, 'preview me', 1);

    expect((await app.inject({ url: `/pp-admin/api/pages/${id}/preview` })).statusCode).toBe(401);

    const preview = await call(editor, 'GET', `/${id}/preview`);
    expect(preview.statusCode).toBe(200);
    expect(preview.body).toContain('preview me');
    expect(preview.body).toContain('noindex');
    expect(preview.headers['cache-control']).toBe('no-store');
    expect(preview.headers['x-robots-tag']).toContain('noindex');
  });

  it('previews the conditions for a chosen test viewer', async () => {
    const { id } = await createPage();
    expect((await call(editor, 'GET', `/${id}/preview?viewer=visitor`)).statusCode).toBe(200);
    expect((await call(editor, 'GET', `/${id}/preview?viewer=root`)).statusCode).toBe(400);
  });

  it('marks and filters changed pages in the list', async () => {
    const { id, slug } = await createPage();
    await save(editor, id, 'changed', 1);
    const list = async (changed: boolean) =>
      (await call(editor, 'GET', `?search=${slug}&changed=${changed}`)).json().data.pages;

    expect(await list(true)).toMatchObject([{ id, hasDraft: true }]);
    expect(await list(false)).toEqual([]);
    expect((await call(editor, 'GET', `?search=${slug}&published=false`)).json().data.pages).toEqual([]);
  });

  it('copies what the builder shows when duplicating', async () => {
    const { id } = await createPage();
    await save(editor, id, 'work in progress', 1);

    const copy = (await call(editor, 'POST', `/${id}/duplicate`)).json().data.page;

    expect(copy.contentJson.text.props.text).toBe('work in progress');
  });
});
