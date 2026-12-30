// PagePress v0.0.26 - 2026-12-30
// Saving drafts, publishing and restoring pages. Templates are pages too.
//
// `contentJson` is what is live, `draftJson` the work in progress (NULL: no changes).
// Every write is one batch whose statements repeat the version in their WHERE clause,
// so that nothing happens if somebody else changed the draft in the meantime.

import { randomUUID } from 'crypto';
import { isDeepStrictEqual } from 'util';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { DraftConflict, RevisionKind } from '@pagepress/types';
import { db } from './db.js';
import { pageRevisions, pages, users, type Page } from './schema.js';
import { AppError, notFound } from './errors.js';
import { guardContent, assertCodeAllowed, sanitizeContent } from './code-guard.js';
import { assertValidTree } from './content-tree.js';
import type { Actor } from './permissions.js';

type Content = Record<string, unknown>;

export type PageActor = Actor & { id: string };

export const AUTOSAVE_INTERVAL_MS = 10 * 60 * 1000;
/** How many revisions of a kind a page keeps */
export const REVISIONS_KEPT: Record<RevisionKind, number> = { publish: 50, autosave: 20, restore: 20, import: 20 };

export async function getPage(id: string): Promise<Page> {
  const [page] = await db.select().from(pages).where(eq(pages.id, id)).limit(1);
  if (!page) throw notFound('Page not found');
  return page;
}

/** What the builder shows */
export function workingContent(page: Pick<Page, 'contentJson' | 'draftJson'>): Content {
  return page.draftJson ?? page.contentJson ?? {};
}

/** 409 that says who changed the draft, and when */
async function versionConflict(id: string): Promise<AppError> {
  const [current] = await db
    .select({ version: pages.version, savedAt: pages.draftSavedAt, savedBy: users.username })
    .from(pages)
    .leftJoin(users, eq(pages.draftSavedBy, users.id))
    .where(eq(pages.id, id))
    .limit(1);
  if (!current) return notFound('Page not found');

  const details: DraftConflict = {
    version: current.version,
    savedBy: current.savedBy,
    savedAt: current.savedAt?.toISOString() ?? null,
  };
  return new AppError(409, 'CONFLICT', 'Someone else saved this page in the meantime', details);
}

/** Refuse early if the caller has not seen the latest draft */
async function assertVersion(page: Page, baseVersion: number | undefined): Promise<void> {
  if (baseVersion !== undefined && baseVersion !== page.version) throw await versionConflict(page.id);
}

/** Copy the working content as it is stored now into a revision, if the version still holds */
function snapshotStatement(page: Page, kind: RevisionKind, userId: string) {
  return db.run(sql`INSERT INTO ${pageRevisions} (id, page_id, content_json, title, kind, created_by)
    SELECT ${randomUUID()}, id, COALESCE(draft_json, content_json), title, ${kind}, ${userId}
    FROM ${pages}
    WHERE id = ${page.id} AND version = ${page.version} AND COALESCE(draft_json, content_json) IS NOT NULL`);
}

/** Delete the revisions of one kind beyond the number that is kept */
function pruneStatement(pageId: string, kind: RevisionKind) {
  return db.run(sql`DELETE FROM ${pageRevisions}
    WHERE page_id = ${pageId} AND kind = ${kind} AND id NOT IN (
      SELECT id FROM ${pageRevisions} WHERE page_id = ${pageId} AND kind = ${kind}
      ORDER BY created_at DESC, rowid DESC LIMIT ${REVISIONS_KEPT[kind]}
    )`);
}

/** The statement that replaces the draft. Content equal to the live one means no draft */
function draftUpdate(page: Page, content: Content, userId: string) {
  const now = new Date();
  return db
    .update(pages)
    .set({
      draftJson: isDeepStrictEqual(content, page.contentJson) ? null : content,
      version: page.version + 1,
      draftSavedBy: userId,
      draftSavedAt: now,
      updatedAt: now,
    })
    .where(and(eq(pages.id, page.id), eq(pages.version, page.version)));
}

/** Write an autosave revision, unless the last one is recent. Returns whether it did */
async function autosaveRevision(page: Page, content: Content, userId: string): Promise<boolean> {
  const [last] = await db
    .select({ createdAt: pageRevisions.createdAt })
    .from(pageRevisions)
    .where(and(eq(pageRevisions.pageId, page.id), eq(pageRevisions.kind, 'autosave')))
    .orderBy(desc(pageRevisions.createdAt))
    .limit(1);
  if (last && Date.now() - last.createdAt.getTime() < AUTOSAVE_INTERVAL_MS) return false;

  await db.batch([
    db.insert(pageRevisions).values({
      id: randomUUID(), pageId: page.id, contentJson: content, title: page.title,
      kind: 'autosave', createdBy: userId, createdAt: new Date(),
    }),
    pruneStatement(page.id, 'autosave'),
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
): Promise<{ version: number; hasDraft: boolean; revisionCreated: boolean }> {
  // The same save again, because the answer to the first one got lost
  if (
    baseVersion === page.version - 1 &&
    page.draftSavedBy === actor.id &&
    isDeepStrictEqual(contentJson, workingContent(page))
  ) {
    return { version: page.version, hasDraft: page.draftJson !== null, revisionCreated: false };
  }
  await assertVersion(page, baseVersion);
  assertValidTree(contentJson);
  const content = guardContent(actor, workingContent(page), contentJson);

  const update = draftUpdate(page, content, actor.id);
  const rowsAffected = keepReplaced
    ? (await db.batch([snapshotStatement(page, 'autosave', actor.id), update, pruneStatement(page.id, 'autosave')]))[1].rowsAffected
    : (await update).rowsAffected;
  if (rowsAffected === 0) throw await versionConflict(page.id);

  return {
    version: page.version + 1,
    hasDraft: !isDeepStrictEqual(content, page.contentJson),
    revisionCreated: await autosaveRevision(page, content, actor.id),
  };
}

/**
 * Keep content that never became the draft, the own version after a conflict.
 * It may contain any code this page has had before.
 */
export async function storeRevision(actor: PageActor, page: Page, contentJson: Content): Promise<void> {
  assertValidTree(contentJson);
  const known = await db
    .select({ contentJson: pageRevisions.contentJson })
    .from(pageRevisions)
    .where(eq(pageRevisions.pageId, page.id));
  assertCodeAllowed(actor, [page.contentJson, page.draftJson, ...known.map((r) => r.contentJson)], contentJson);

  await db.batch([
    db.insert(pageRevisions).values({
      id: randomUUID(), pageId: page.id, contentJson: sanitizeContent(contentJson), title: page.title,
      kind: 'autosave', createdBy: actor.id, createdAt: new Date(),
    }),
    pruneStatement(page.id, 'autosave'),
  ]);
}

/** Make the draft live and write a revision. Without a draft, the content stays as it is */
export async function publishPage(actor: PageActor, page: Page, baseVersion?: number): Promise<void> {
  await assertVersion(page, baseVersion);
  const now = new Date();

  const [, updated] = await db.batch([
    snapshotStatement(page, 'publish', actor.id),
    db
      .update(pages)
      .set({
        contentJson: sql`COALESCE(${pages.draftJson}, ${pages.contentJson})`,
        draftJson: null,
        published: true,
        publishedAt: now,
        updatedAt: now,
      })
      .where(and(eq(pages.id, page.id), eq(pages.version, page.version))),
    pruneStatement(page.id, 'publish'),
  ]);
  if (updated.rowsAffected === 0) throw await versionConflict(page.id);
}

/** Take the page offline. Content, draft and revisions stay */
export async function unpublishPage(pageId: string): Promise<void> {
  await db.update(pages).set({ published: false, updatedAt: new Date() }).where(eq(pages.id, pageId));
}

/** Go back to the published content. The draft is kept as a revision */
export async function discardDraft(actor: PageActor, page: Page, baseVersion?: number): Promise<{ version: number }> {
  await assertVersion(page, baseVersion);
  if (!page.draftJson) return { version: page.version };

  const [, updated] = await db.batch([
    snapshotStatement(page, 'restore', actor.id),
    db
      .update(pages)
      .set({ draftJson: null, version: page.version + 1, draftSavedBy: actor.id, draftSavedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(pages.id, page.id), eq(pages.version, page.version))),
    pruneStatement(page.id, 'restore'),
  ]);
  if (updated.rowsAffected === 0) throw await versionConflict(page.id);
  return { version: page.version + 1 };
}

export async function getRevision(pageId: string, revisionId: string) {
  const [revision] = await db
    .select()
    .from(pageRevisions)
    .where(and(eq(pageRevisions.id, revisionId), eq(pageRevisions.pageId, pageId)))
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
): Promise<{ version: number; replacedRevisionId: string | null }> {
  await assertVersion(page, baseVersion);
  const revision = await getRevision(page.id, revisionId);
  const current = workingContent(page);
  assertValidTree(revision.contentJson);
  // Bringing back code that has been removed is adding code
  const content = guardContent(actor, current, revision.contentJson);

  const update = draftUpdate(page, content, actor.id);
  let replacedRevisionId: string | null = null;
  let rowsAffected: number;
  if (Object.keys(current).length === 0 || isDeepStrictEqual(current, content)) {
    ({ rowsAffected } = await update);
  } else {
    replacedRevisionId = randomUUID();
    const [, updated] = await db.batch([
      db.run(sql`INSERT INTO ${pageRevisions} (id, page_id, content_json, title, kind, created_by)
        SELECT ${replacedRevisionId}, id, COALESCE(draft_json, content_json), title, 'restore', ${actor.id}
        FROM ${pages} WHERE id = ${page.id} AND version = ${page.version}`),
      update,
      pruneStatement(page.id, 'restore'),
    ]);
    rowsAffected = updated.rowsAffected;
  }
  if (rowsAffected === 0) throw await versionConflict(page.id);

  return { version: page.version + 1, replacedRevisionId };
}
