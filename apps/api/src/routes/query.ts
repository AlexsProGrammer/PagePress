// What the builder needs to show loops and entry templates with real entries. Only published entries,
// and only of types the user may read

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { contentPermission, loopQuerySchema, type Permission } from '@pagepress/types';
import { db } from '../lib/db.js';
import { contentTypes, entries, users } from '../lib/schema.js';
import { requireAuth, requireContent } from '../middleware/auth.js';
import { assertPermissions } from '../lib/permissions.js';
import { assertValidTree } from '../lib/content-tree.js';
import { CONTENT_BODY_LIMIT, notFound } from '../lib/errors.js';
import { ITEM_COLUMNS, newQueryCache, toItems } from '../lib/query-entries.js';
import { renderLoopPreview } from '../lib/page-renderer.js';
import { getSettings } from '../lib/settings-service.js';

const itemSchema = z.strictObject({
  /** A certain entry, or else the newest one of the type */
  entryId: z.string().max(100).optional(),
  type: z.string().max(40).optional(),
}).refine((query) => query.entryId || query.type, 'Name an entry or a type');

const previewSchema = z.strictObject({
  /** The loop and what is in it, as a tree whose ROOT holds the loop */
  content: z.record(z.string(), z.unknown()),
  /** The example entry the loop is shown in */
  entryId: z.string().max(100).optional(),
});

const mayRead = (request: FastifyRequest, type: string) =>
  assertPermissions(request.user!, contentPermission(type, 'read') as Permission);

async function itemOf(request: FastifyRequest, where: { entryId?: string; type?: string }) {
  const [row] = await db.select({ ...ITEM_COLUMNS, typeSlug: contentTypes.slug }).from(entries)
    .innerJoin(contentTypes, eq(contentTypes.id, entries.typeId))
    .leftJoin(users, eq(users.id, entries.authorId))
    .where(and(
      eq(entries.published, true), isNull(entries.deletedAt),
      where.entryId ? eq(entries.id, where.entryId) : eq(contentTypes.slug, where.type!),
    ))
    .orderBy(desc(entries.createdAt)).limit(1);
  if (!row) return null;
  mayRead(request, row.typeSlug);
  return (await toItems([row], newQueryCache()))[0]!;
}

export async function queryRoutes(fastify: FastifyInstance): Promise<void> {
  const read = { preHandler: [requireAuth, requireContent('read')] };

  fastify.get('/item', read, async (request, reply) => {
    const where = itemSchema.parse(request.query);
    if (where.type) mayRead(request, where.type);
    return reply.send({ success: true, data: { item: await itemOf(request, where) } });
  });

  fastify.post('/preview', { ...read, bodyLimit: CONTENT_BODY_LIMIT }, async (request, reply) => {
    const { content, entryId } = previewSchema.parse(request.body);
    assertValidTree(content);
    // Every loop in it needs the permission for its type
    for (const node of Object.values(content as Record<string, { type?: { resolvedName?: string }; props?: unknown }>)) {
      if (node.type?.resolvedName !== 'QueryLoop') continue;
      const query = loopQuerySchema.parse(node.props ?? {});
      if (query.source === 'type') mayRead(request, query.type);
    }
    const item = entryId ? await itemOf(request, { entryId }) : null;
    if (entryId && !item) throw notFound('Entry not found');

    const result = await renderLoopPreview(content, {
      site: await getSettings(), page: null, viewer: request.user ?? null, item, query: {},
    });
    return reply.send({ success: true, data: result });
  });
}
