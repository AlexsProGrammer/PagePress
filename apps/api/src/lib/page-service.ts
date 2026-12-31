// PagePress v0.0.37 - 2026-12-30
// Saving drafts, publishing and restoring pages. Templates are pages too.
//
// `contentJson` is what is live, `draftJson` the work in progress (NULL: no changes).
// Every write is one batch whose statements repeat the version in their WHERE clause,
// so that nothing happens if somebody else changed the draft in the meantime.

import { randomUUID } from 'crypto';
import { isDeepStrictEqual } from 'util';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Origin, PageSaveReason, PageSaveValue, PageType } from '@pagepress/plugin-sdk';
import type { DraftConflict, RevisionKind, SafeUser } from '@pagepress/types';
import { hooks } from './hooks.js';
import { db } from './db.js';
import { globalElementRevisions, globalElements, pageRevisions, pages, users, type Page } from './schema.js';
import { assertNoCycle, referencedContents } from './global-elements.js';
import { AppError, notFound } from './errors.js';
import { guardContent, assertCodeAllowed, sanitizeContent } from './code-guard.js';
import { assertValidTree } from './content-tree.js';
import { runBatch, syncAddresses } from './page-paths.js';
import type { Actor } from './permissions.js';

type Content = Record<string, unknown>;

export type PageActor = Actor & SafeUser;

/** Let the guards look at, change or stop a save of a page or template */
export async function beforeSavePage(
  value: PageSaveValue,
  ctx: { pageId: string | null; type: PageType; user: SafeUser; reason: PageSaveReason },
): Promise<PageSaveValue> {
  const result = await hooks.filters.apply('page.beforeSave', value, ctx);
  // A changed tree is checked like one that the builder sends
  if (result.contentJson !== value.contentJson) assertValidTree(result.contentJson);
  return result;
}

/** Tell that a page was stored, with the state it has now */
export async function emitPageSaved(id: string, user: SafeUser, reason: PageSaveReason): Promise<void> {
  if (!hooks.actions.has('page.saved')) return;
  await hooks.actions.emit('page.saved', { page: await getPage(id), user, reason });
}

export const AUTOSAVE_INTERVAL_MS = 10 * 60 * 1000;
/** How many revisions of a kind a page keeps */
export const REVISIONS_KEPT: Record<RevisionKind, number> = { publish: 50, autosave: 20, restore: 20, import: 20 };

/**
 * Where a document with drafts and revisions is stored. Global elements use the same
 * property names as pages, so the functions here work for both
 */
export interface DocumentStore {
  table: typeof pages;
  revisions: typeof pageRevisions;
  /** Shown in "… not found" */
  name: string;
  /** Refuse content that this kind of document cannot hold */
  check?: (id: string, content: Content) => Promise<void>;
  /** Stored documents with more than a body, the field values of an entry, in `data` and `draftData` */
  hasData?: boolean;
  /** What a loaded row needs to be used here */
  decorate?: (row: Page) => Promise<Page>;
  beforeSave?: (actor: PageActor, page: Page, content: Content, reason: 'draft' | 'restore') => Promise<Content>;
  saved?: (id: string, actor: PageActor, reason: 'draft' | 'restore') => Promise<void>;
  published?: (id: string, actor: PageActor, event: { ip?: string; bulk?: boolean }) => Promise<void>;
  /** Throws when the draft is not fit to go live */
  beforePublish?: (page: Page) => void;
  /** Run before the change, in its batch, to keep tables that follow the data */
  reindex?: (page: Page, data: Record<string, unknown>) => BatchItem<'sqlite'>[];
}

export const PAGE_STORE: DocumentStore = {
  table: pages,
  revisions: pageRevisions,
  name: 'Page',
  beforeSave: async (actor, page, contentJson, reason) =>
    (await beforeSavePage({ title: page.title, contentJson }, { pageId: page.id, type: page.type, user: actor, reason })).contentJson,
  saved: (id, actor, reason) => emitPageSaved(id, actor, reason),
  published: async (id, actor, event) => {
    await hooks.actions.emit('page.published', { ...event, page: await getPage(id), user: actor });
  },
};

/** The field values of an entry that are stored next to the body */
const dataOf = (page: Page) => page as Page & { data: Content; draftData: Content | null };

/** Whether there is anything that is not published */
export function hasDraft(page: Page): boolean {
  return page.draftJson !== null || ((page as { draftData?: unknown }).draftData ?? null) !== null;
}

export const GLOBAL_ELEMENT_STORE: DocumentStore = {
  table: globalElements as unknown as typeof pages,
  revisions: globalElementRevisions as unknown as typeof pageRevisions,
  name: 'Global element',
  check: assertNoCycle,
};

export async function getPage(id: string, store = PAGE_STORE): Promise<Page> {
  const [page] = await db.select().from(store.table).where(eq(store.table.id, id)).limit(1);
  if (!page || page.deletedAt) throw notFound(`${store.name} not found`);
  return store.decorate ? store.decorate(page) : page;
}

/**
 * The code that is already there: in the content itself, and in the global elements it
 * refers to, so that detaching one does not count as adding its code
 */
async function codeBaseline(content: Content): Promise<unknown[]> {
  return [content, ...(await referencedContents(content))];
}

/** What the builder shows */
export function workingContent(page: Pick<Page, 'contentJson' | 'draftJson'>): Content {
  return page.draftJson ?? page.contentJson ?? {};
}

/** 409 that says who changed the draft, and when */
export async function versionConflict(id: string, store: DocumentStore): Promise<AppError> {
  const { table } = store;
  const [current] = await db
    .select({ version: table.version, savedAt: table.draftSavedAt, savedBy: users.username })
    .from(table)
    .leftJoin(users, eq(table.draftSavedBy, users.id))
    .where(eq(table.id, id))
    .limit(1);
  if (!current) return notFound(`${store.name} not found`);

  const details: DraftConflict = {
    version: current.version,
    savedBy: current.savedBy,
    savedAt: current.savedAt?.toISOString() ?? null,
  };
  return new AppError(409, 'CONFLICT', `Someone else saved this ${store.name.toLowerCase()} in the meantime`, details);
}

/** Refuse early if the caller has not seen the latest draft */
export async function assertVersion(page: Page, baseVersion: number | undefined, store: DocumentStore): Promise<void> {
  if (baseVersion !== undefined && baseVersion !== page.version) throw await versionConflict(page.id, store);
}

/** Copy the working content as it is stored now into a revision, if the version still holds */
export function snapshotStatement(page: Page, kind: RevisionKind, userId: string, store: DocumentStore, revisionId: string = randomUUID()) {
  const { table, revisions, hasData } = store;
  // An entry without a builder has no body, and its revision an empty one
  const body = hasData ? sql`COALESCE(draft_json, content_json, '{}')` : sql`COALESCE(draft_json, content_json)`;
  const data = hasData ? { column: sql`, data`, value: sql`, COALESCE(draft_data, data)` } : { column: sql``, value: sql`` };
  return db.run(sql`INSERT INTO ${revisions} (id, ${sql.identifier(revisions.pageId.name)}, content_json, title, kind, created_by${data.column})
    SELECT ${revisionId}, id, ${body}, ${table.title}, ${kind}, ${userId}${data.value}
    FROM ${table}
    WHERE id = ${page.id} AND version = ${page.version} AND ${body} IS NOT NULL`);
}

/** Delete the revisions of one kind beyond the number that is kept */
export function pruneStatement(pageId: string, kind: RevisionKind, { revisions }: DocumentStore) {
  const parent = sql.identifier(revisions.pageId.name);
  return db.run(sql`DELETE FROM ${revisions}
    WHERE ${parent} = ${pageId} AND kind = ${kind} AND id NOT IN (
      SELECT id FROM ${revisions} WHERE ${parent} = ${pageId} AND kind = ${kind}
      ORDER BY created_at DESC, rowid DESC LIMIT ${REVISIONS_KEPT[kind]}
    )`);
}

/** The statement that replaces the draft. Content equal to the live one means no draft */
function draftUpdate(page: Page, content: Content, userId: string, { table }: DocumentStore) {
  const now = new Date();
  return db
    .update(table)
    .set({
      draftJson: isDeepStrictEqual(content, page.contentJson) ? null : content,
      version: page.version + 1,
      draftSavedBy: userId,
      draftSavedAt: now,
      updatedAt: now,
    })
    .where(and(eq(table.id, page.id), eq(table.version, page.version)));
}

/** Write an autosave revision, unless the last one is recent. Returns whether it did */
export async function autosaveRevision(page: Page, content: Content, userId: string, store: DocumentStore): Promise<boolean> {
  const { revisions } = store;
  const [last] = await db
    .select({ createdAt: revisions.createdAt })
    .from(revisions)
    .where(and(eq(revisions.pageId, page.id), eq(revisions.kind, 'autosave')))
    .orderBy(desc(revisions.createdAt))
    .limit(1);
  if (last && Date.now() - last.createdAt.getTime() < AUTOSAVE_INTERVAL_MS) return false;

  await db.batch([
    db.insert(revisions).values({
      id: randomUUID(), pageId: page.id, contentJson: content, title: page.title,
      kind: 'autosave', createdBy: userId, createdAt: new Date(),
      ...(store.hasData ? { data: dataOf(page).draftData ?? dataOf(page).data } : {}),
    }),
    pruneStatement(page.id, 'autosave', store),
  ]);
  return true;
}

export interface SaveDraftInput {
  contentJson: Content;
  baseVersion: number;
  /** Keep the draft that this save replaces as a revision, after a conflict */
  keepReplaced?: boolean;
}

export async function saveDraft(
  actor: PageActor,
  page: Page,
  { contentJson, baseVersion, keepReplaced }: SaveDraftInput,
  store = PAGE_STORE,
): Promise<{ version: number; hasDraft: boolean }> {
  // The same save again, because the answer to the first one got lost
  if (
    baseVersion === page.version - 1 &&
    page.draftSavedBy === actor.id &&
    isDeepStrictEqual(contentJson, workingContent(page))
  ) {
    return { version: page.version, hasDraft: hasDraft(page) };
  }
  await assertVersion(page, baseVersion, store);
  assertValidTree(contentJson);
  await store.check?.(page.id, contentJson);
  let content = guardContent(actor, await codeBaseline(workingContent(page)), contentJson);
  if (store.beforeSave) content = await store.beforeSave(actor, page, content, 'draft');

  const update = draftUpdate(page, content, actor.id, store);
  const rowsAffected = keepReplaced
    ? (await db.batch([snapshotStatement(page, 'autosave', actor.id, store), update, pruneStatement(page.id, 'autosave', store)]))[1].rowsAffected
    : (await update).rowsAffected;
  if (rowsAffected === 0) throw await versionConflict(page.id, store);

  await autosaveRevision(page, content, actor.id, store);
  await store.saved?.(page.id, actor, 'draft');
  return {
    version: page.version + 1,
    hasDraft: !isDeepStrictEqual(content, page.contentJson) || (!!store.hasData && dataOf(page).draftData !== null),
  };
}

/**
 * Keep content that never became the draft, the own version after a conflict.
 * It may contain any code this page has had before.
 */
export async function storeRevision(actor: PageActor, page: Page, contentJson: Content, store = PAGE_STORE): Promise<void> {
  const { revisions } = store;
  assertValidTree(contentJson);
  const known = await db
    .select({ contentJson: revisions.contentJson })
    .from(revisions)
    .where(eq(revisions.pageId, page.id));
  const before = [page.contentJson, page.draftJson, ...known.map((r) => r.contentJson)];
  assertCodeAllowed(actor, [...before, ...(await referencedContents(workingContent(page)))], contentJson);

  await db.batch([
    db.insert(revisions).values({
      id: randomUUID(), pageId: page.id, contentJson: sanitizeContent(contentJson), title: page.title,
      kind: 'autosave', createdBy: actor.id, createdAt: new Date(),
      ...(store.hasData ? { data: dataOf(page).draftData ?? dataOf(page).data } : {}),
    }),
    pruneStatement(page.id, 'autosave', store),
  ]);
}

/** Make the draft live and write a revision. Without a draft, the content stays as it is */
export async function publishPage(
  actor: PageActor,
  page: Page,
  baseVersion?: number,
  store = PAGE_STORE,
  event: { ip?: string; bulk?: boolean } = {},
): Promise<void> {
  const { table } = store;
  await assertVersion(page, baseVersion, store);
  store.beforePublish?.(page);
  const now = new Date();

  const [, updated] = await db.batch([
    snapshotStatement(page, 'publish', actor.id, store),
    db
      .update(table)
      .set({
        contentJson: sql`COALESCE(${table.draftJson}, ${table.contentJson})`,
        draftJson: null,
        ...(store.hasData ? { data: sql`COALESCE(draft_data, data)`, draftData: null } : {}),
        published: true,
        publishedAt: now,
        updatedAt: now,
        ...(store !== GLOBAL_ELEMENT_STORE ? { scheduledAt: null } : {}),
      })
      .where(and(eq(table.id, page.id), eq(table.version, page.version))),
    pruneStatement(page.id, 'publish', store),
  ]);
  if (updated.rowsAffected === 0) throw await versionConflict(page.id, store);
  // A live page takes its address from the redirects, so they are brought up to date
  if (store !== GLOBAL_ELEMENT_STORE) await syncAddresses();
  await store.published?.(page.id, actor, event);
}

/** Take the page offline. Content, draft and revisions stay */
export async function unpublishPage(pageId: string, event: Origin & { bulk?: boolean }): Promise<void> {
  await db.update(pages).set({ published: false, updatedAt: new Date() }).where(eq(pages.id, pageId));
  await syncAddresses();
  await hooks.actions.emit('page.unpublished', { ...event, page: await getPage(pageId) });
}

/** Go back to the published content. The draft is kept as a revision */
export async function discardDraft(actor: PageActor, page: Page, baseVersion?: number, store = PAGE_STORE): Promise<{ version: number }> {
  const { table } = store;
  await assertVersion(page, baseVersion, store);
  if (!hasDraft(page)) return { version: page.version };

  const results = await runBatch([
    ...(store.reindex?.(page, dataOf(page).data) ?? []),
    snapshotStatement(page, 'restore', actor.id, store),
    db
      .update(table)
      .set({
        draftJson: null, version: page.version + 1, draftSavedBy: actor.id, draftSavedAt: new Date(), updatedAt: new Date(),
        ...(store.hasData ? { draftData: null } : {}),
      })
      .where(and(eq(table.id, page.id), eq(table.version, page.version))),
    pruneStatement(page.id, 'restore', store),
  ]);
  const updated = results[results.length - 2] as { rowsAffected: number };
  if (updated.rowsAffected === 0) throw await versionConflict(page.id, store);
  return { version: page.version + 1 };
}

export async function getRevision(pageId: string, revisionId: string, { revisions }: DocumentStore = PAGE_STORE) {
  const [revision] = await db
    .select()
    .from(revisions)
    .where(and(eq(revisions.id, revisionId), eq(revisions.pageId, pageId)))
    .limit(1);
  if (!revision) throw notFound('Revision not found');
  return revision;
}

/**
 * Put a revision into the draft, never directly live. The replaced draft is kept
 * as a revision, whose ID is returned so that the restore can be undone.
 */
export async function restoreRevision(
  actor: PageActor,
  page: Page,
  revisionId: string,
  baseVersion?: number,
  store = PAGE_STORE,
): Promise<{ version: number; replacedRevisionId: string | null }> {
  await assertVersion(page, baseVersion, store);
  const revision = await getRevision(page.id, revisionId, store);
  const current = workingContent(page);
  assertValidTree(revision.contentJson);
  await store.check?.(page.id, revision.contentJson);
  // Bringing back code that has been removed is adding code
  let content = guardContent(actor, await codeBaseline(current), revision.contentJson);
  if (store.beforeSave) content = await store.beforeSave(actor, page, content, 'restore');

  // The field values of an entry come back with its body
  const data = store.hasData ? (revision as unknown as { data: Content }).data : null;
  const workingData = store.hasData ? dataOf(page).draftData ?? dataOf(page).data : null;
  const update = data === null ? draftUpdate(page, content, actor.id, store) : db
    .update(store.table)
    .set({
      draftJson: isDeepStrictEqual(content, page.contentJson ?? {}) ? null : content,
      draftData: isDeepStrictEqual(data, dataOf(page).data) ? null : data,
      version: page.version + 1, draftSavedBy: actor.id, draftSavedAt: new Date(), updatedAt: new Date(),
    } as Partial<typeof pages.$inferInsert>)
    .where(and(eq(store.table.id, page.id), eq(store.table.version, page.version)));
  const reindex = data === null ? [] : store.reindex?.(page, data) ?? [];

  let replacedRevisionId: string | null = null;
  const unchanged = isDeepStrictEqual(current, content) && isDeepStrictEqual(data, workingData);
  if (!unchanged && (store.hasData || Object.keys(current).length > 0)) replacedRevisionId = randomUUID();
  const results = await runBatch([
    ...reindex,
    ...(replacedRevisionId ? [snapshotStatement(page, 'restore', actor.id, store, replacedRevisionId)] : []),
    update,
    ...(replacedRevisionId ? [pruneStatement(page.id, 'restore', store)] : []),
  ]);
  const updated = results[reindex.length + (replacedRevisionId ? 1 : 0)] as { rowsAffected: number };
  if (updated.rowsAffected === 0) throw await versionConflict(page.id, store);
  await store.saved?.(page.id, actor, 'restore');

  return { version: page.version + 1, replacedRevisionId };
}
