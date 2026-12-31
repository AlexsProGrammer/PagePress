// PagePress v0.0.37 - 2026-12-30
// Global elements: stored once, referenced by pages. Their drafts, publishing and
// revisions are in page-versions.ts

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { booleanQuery } from '../lib/validation.js';
import { and, asc, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { isDeepStrictEqual } from 'util';
import {
  detachGlobalElement, removeMarks, safeId, wrapInDocument, type TreeNode,
} from '@pagepress/types';
import { db } from '../lib/db.js';
import { globalElementRevisions, globalElements, entries, entryRevisions, pageRevisions, pages } from '../lib/schema.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { conflict, notFound, unprocessable, CONTENT_BODY_LIMIT } from '../lib/errors.js';
import { assertPermissions } from '../lib/permissions.js';
import { guardContent } from '../lib/code-guard.js';
import { assertElementTree, assertValidTree } from '../lib/content-tree.js';
import { findUses, loadGlobalElements, referencedContents, type ElementUses } from '../lib/global-elements.js';
import { loadStyleClasses } from '../lib/style-classes.js';
import { renderElementContent } from '../lib/renderer.js';
import { getTheme } from '../lib/theme-service.js';
import { workingContent } from '../lib/page-service.js';
import { audit } from '../lib/activity-log.js';

type Content = Record<string, TreeNode>;

const name = z.string().trim().min(1).max(255);

const createSchema = z.strictObject({
  name,
  tree: z.record(z.string(), z.unknown()),
  /** The page the element comes from, so that code it already has is not new */
  sourcePageId: z.string().optional(),
});
const renameSchema = z.strictObject({ name });
const deleteSchema = z.strictObject({ detach: booleanQuery.optional() });
const renderSchema = z.strictObject({ prefix: z.string().max(200).optional() });

/** An entry of an earlier version: one element without its children, which nothing renders */
function isLeftover(content: unknown): boolean {
  return typeof content !== 'object' || content === null || !('ROOT' in content);
}

async function getElement(id: string) {
  const [element] = await db.select().from(globalElements).where(eq(globalElements.id, id)).limit(1);
  if (!element) throw notFound('Global element not found');
  return element;
}

async function log(request: FastifyRequest, action: string, id: string, entityName: string, details?: Record<string, unknown>) {
  await audit(request, `global_element.${action}`, { type: 'global_element', id: id, name: entityName }, details);
}

/** Content with the references to an element replaced by its content, and old marks gone */
function detached(content: Record<string, unknown> | null, id: string, element: Record<string, unknown>) {
  if (!content) return content;
  const unmarked = removeMarks(content as unknown as Content, id);
  // A leftover entry has no content that could be put anywhere
  if (isLeftover(element)) return unmarked as Record<string, unknown>;
  return detachGlobalElement(unmarked, id, element as unknown as Content).content as Record<string, unknown>;
}

/**
 * Turn every use of an element into ordinary elements, then delete it. One batch, and the
 * element stays if anything that uses it changed in the meantime
 */
async function detachAndDelete(request: FastifyRequest, id: string, uses: ElementUses): Promise<void> {
  const user = request.user!;
  const element = await getElement(id);
  const now = new Date();
  const statements = [];

  const targets = [
    { table: pages, revisions: pageRevisions, ids: uses.pages.filter((p) => !p.entry).map((p) => p.id) },
    {
      table: entries as unknown as typeof pages,
      revisions: entryRevisions as unknown as typeof pageRevisions,
      ids: uses.pages.filter((p) => p.entry).map((p) => p.id),
    },
    {
      table: globalElements as unknown as typeof pages,
      revisions: globalElementRevisions as unknown as typeof pageRevisions,
      ids: uses.globalElements.map((e) => e.id),
    },
  ];
  for (const { table, revisions, ids } of targets) {
    for (const targetId of ids) {
      const [document] = await db.select().from(table).where(eq(table.id, targetId)).limit(1);
      if (!document) continue;

      const contentJson = detached(document.contentJson, id, element.contentJson);
      let draftJson = detached(document.draftJson, id, element.contentJson);
      // The two are copied apart, with different IDs. A draft that was none stays none
      if (document.draftJson && isDeepStrictEqual(document.draftJson, document.contentJson)) draftJson = null;
      const liveChanges = !isDeepStrictEqual(contentJson, document.contentJson);
      if (liveChanges && document.published) assertPermissions(user, 'pages.publish');

      const before = workingContent(document);
      // Revisions of entries hold the field values too
      const values = document as unknown as { data?: unknown; draftData?: unknown };
      statements.push(
        db.insert(revisions).values({
          id: randomUUID(), pageId: targetId, contentJson: before, title: document.title,
          kind: 'restore', createdBy: user.id, createdAt: now,
          ...(values.data ? { data: values.draftData ?? values.data } : {}),
        }),
        db
          .update(table)
          .set({ contentJson, draftJson, version: document.version + 1, draftSavedBy: user.id, draftSavedAt: now, updatedAt: now })
          .where(and(eq(table.id, targetId), eq(table.version, document.version))),
      );
    }
  }

  // Refers to it still: something was saved while this ran
  const reference = `%"globalElementId":"${id}"%`;
  const remove = db.delete(globalElements).where(and(
    eq(globalElements.id, id),
    sql`NOT EXISTS (SELECT 1 FROM ${pages} WHERE content_json LIKE ${reference} OR draft_json LIKE ${reference})`,
    sql`NOT EXISTS (SELECT 1 FROM ${entries} WHERE content_json LIKE ${reference} OR draft_json LIKE ${reference})`,
    sql`NOT EXISTS (SELECT 1 FROM global_elements AS other
      WHERE other.id <> ${id} AND (other.content_json LIKE ${reference} OR other.draft_json LIKE ${reference}))`,
  ));

  if (statements.length === 0) {
    await remove;
  } else {
    await db.batch([statements[0]!, ...statements.slice(1), remove]);
  }
  const [left] = await db.select({ id: globalElements.id }).from(globalElements).where(eq(globalElements.id, id)).limit(1);
  if (left) throw conflict('A page changed while the element was being detached. Please try again.');
}

export async function globalElementsRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get('/', { preHandler: [requireAuth, requirePermission('templates.read')] }, async (_request, reply) => {
    const rows = await db.select().from(globalElements).orderBy(asc(globalElements.title));
    const uses = await findUses(rows.map((row) => row.id));

    return reply.send({
      success: true,
      data: {
        globalElements: rows.map((row) => ({
          id: row.id,
          name: row.title,
          locale: row.locale,
          uses: uses.get(row.id)!.pages.length + uses.get(row.id)!.globalElements.length,
          hasDraft: row.draftJson !== null,
          leftover: isLeftover(row.contentJson),
          updatedAt: row.updatedAt,
        })),
      },
    });
  });

  fastify.get('/:id', { preHandler: [requireAuth, requirePermission('templates.read')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const element = await getElement(id);
    if (isLeftover(element.contentJson)) {
      throw unprocessable('This entry was left over by an earlier version. It has no content that can be edited.');
    }
    return reply.send({ success: true, data: { globalElement: element } });
  });

  fastify.get('/:id/uses', { preHandler: [requireAuth, requirePermission('templates.read')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    await getElement(id);
    return reply.send({ success: true, data: (await findUses([id])).get(id) });
  });

  /** The published element as the builder's canvas shows it, without any code */
  fastify.get('/:id/render', { preHandler: [requireAuth, requirePermission('pages.read')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const { prefix } = renderSchema.parse(request.query);
    const element = await getElement(id);
    if (isLeftover(element.contentJson)) throw notFound('Global element not found');

    const theme = await getTheme();
    const globals = await loadGlobalElements([element.contentJson]);
    const classes = await loadStyleClasses();
    const rendered = await renderElementContent(element.contentJson, safeId(prefix) || `pp-${safeId(id)}`, theme, {
      globals,
      canvas: true,
      classes,
    });

    return reply.send({
      success: true,
      data: { name: element.title, hasDraft: element.draftJson !== null, ...rendered },
    });
  });

  fastify.post('/', { preHandler: [requireAuth, requirePermission('templates.create')], bodyLimit: CONTENT_BODY_LIMIT }, async (request, reply) => {
    const { name: title, tree, sourcePageId } = createSchema.parse(request.body);
    const user = request.user!;
    assertElementTree(tree);
    const document = wrapInDocument(tree as unknown as Parameters<typeof wrapInDocument>[0]);
    assertValidTree(document);

    let before: unknown[] | null = null;
    if (sourcePageId && user.permissions.includes('pages.read')) {
      const [source] = await db.select().from(pages).where(eq(pages.id, sourcePageId)).limit(1);
      if (source) before = [workingContent(source), ...(await referencedContents(workingContent(source)))];
    }
    // New elements are live at once: nothing shows them before a page is published
    const contentJson = guardContent(user, before, document as unknown as Record<string, unknown>);
    const id = randomUUID();
    const now = new Date();

    await db.batch([
      db.insert(globalElements).values({
        id, title, contentJson, publishedAt: now, createdBy: user.id, createdAt: now, updatedAt: now,
      }),
      db.insert(globalElementRevisions).values({
        id: randomUUID(), pageId: id, contentJson, title, kind: 'publish', createdBy: user.id, createdAt: now,
      }),
    ]);
    await log(request, 'create', id, title);

    return reply.status(201).send({ success: true, data: { globalElement: await getElement(id) } });
  });

  fastify.put('/:id', { preHandler: [requireAuth, requirePermission('templates.update')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const { name: title } = renameSchema.parse(request.body);
    await getElement(id);

    await db.update(globalElements).set({ title, updatedAt: new Date() }).where(eq(globalElements.id, id));
    await log(request, 'update', id, title);

    return reply.send({ success: true, data: { globalElement: await getElement(id) } });
  });

  /** An element that is in use is only deleted with `?detach=true` */
  fastify.delete('/:id', { preHandler: [requireAuth, requirePermission('templates.delete')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const { detach } = deleteSchema.parse(request.query);
    const element = await getElement(id);
    const uses = (await findUses([id])).get(id)!;
    const count = uses.pages.length + uses.globalElements.length;

    if (count > 0) {
      if (!detach) {
        throw conflict(`This element is used in ${count} place(s). Detach it there first.`);
      }
      assertPermissions(request.user!, 'pages.update');
      // Only marks of an earlier version count for a leftover entry
      if (!isLeftover(element.contentJson)) assertPermissions(request.user!, 'templates.update');
      await detachAndDelete(request, id, uses);
    } else {
      await db.delete(globalElements).where(eq(globalElements.id, id));
    }
    await log(request, 'delete', id, element.title, count > 0 ? { detachedFrom: count } : undefined);

    return reply.send({ success: true, data: { message: 'Global element deleted', detachedFrom: count } });
  });
}
