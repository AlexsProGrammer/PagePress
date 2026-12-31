// PagePress v0.0.43 - 2026-12-31
// The trash: list, restore and delete for good

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { and, inArray, isNotNull } from 'drizzle-orm';
import type { TrashItem } from '@pagepress/types';
import { db } from '../lib/db.js';
import { pages, sectionTemplates } from '../lib/schema.js';
import { requireAuth, requireAnyPermission } from '../middleware/auth.js';
import { assertPermissions } from '../lib/permissions.js';
import { audit } from '../lib/activity-log.js';
import { purgePages, restorePages } from '../lib/trash.js';

const itemsSchema = z.strictObject({
  items: z.array(z.strictObject({
    id: z.string().min(1).max(100),
    kind: z.enum(['page', 'post', 'template', 'sectionTemplate']),
    slug: z.string().min(1).max(255).optional(),
  })).min(1).max(100),
});

/**
 * The IDs of the items by where they are stored. The permission is decided by what is stored,
 * not by the kind that the request names
 */
async function sortItems(request: FastifyRequest) {
  const { items } = itemsSchema.parse(request.body);
  const user = request.user!;
  const pageIds = items.filter((item) => item.kind !== 'sectionTemplate').map((item) => item.id);
  const sectionIds = items.filter((item) => item.kind === 'sectionTemplate').map((item) => item.id);

  if (sectionIds.length > 0) assertPermissions(user, 'templates.delete');
  const stored = pageIds.length > 0
    ? await db.select({ id: pages.id, type: pages.type }).from(pages).where(inArray(pages.id, pageIds))
    : [];
  if (stored.some((page) => page.type === 'template')) assertPermissions(user, 'templates.delete');
  if (stored.some((page) => page.type !== 'template')) assertPermissions(user, 'pages.delete');

  const slugs = new Map(items.flatMap((item) => (item.slug ? [[item.id, item.slug] as const] : [])));
  return { items, pageIds, sectionIds, slugs };
}

const canTrash = requireAnyPermission('pages.delete', 'templates.delete');

export async function trashRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /trash - What is in the trash, of the kinds the user may delete
   */
  fastify.get('/', { preHandler: [requireAuth, canTrash] }, async (request, reply) => {
    const { permissions } = request.user!;
    const items: TrashItem[] = [];

    const rows = await db
      .select({ id: pages.id, type: pages.type, title: pages.title, trashed: pages.trashed, deletedAt: pages.deletedAt })
      .from(pages)
      .where(isNotNull(pages.deletedAt));
    for (const row of rows) {
      if (!permissions.includes(row.type === 'template' ? 'templates.delete' : 'pages.delete')) continue;
      items.push({ id: row.id, kind: row.type, title: row.title, slug: row.trashed?.slug ?? '', deletedAt: row.deletedAt!.toISOString() });
    }

    if (permissions.includes('templates.delete')) {
      const sections = await db
        .select({ id: sectionTemplates.id, title: sectionTemplates.name, deletedAt: sectionTemplates.deletedAt })
        .from(sectionTemplates)
        .where(isNotNull(sectionTemplates.deletedAt));
      items.push(...sections.map((row) => ({
        id: row.id, kind: 'sectionTemplate' as const, title: row.title, slug: '', deletedAt: row.deletedAt!.toISOString(),
      })));
    }

    items.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
    return reply.send({ success: true, data: { items } });
  });

  /**
   * POST /trash/restore - Bring items back. A page is published again only for who may publish
   */
  fastify.post('/restore', { preHandler: [requireAuth, canTrash] }, async (request, reply) => {
    const { items, pageIds, sectionIds, slugs } = await sortItems(request);

    // Pages first: if an address is taken, nothing at all is restored
    await restorePages(pageIds, slugs, request.user!.permissions.includes('pages.publish'));
    if (sectionIds.length > 0) {
      await db.update(sectionTemplates).set({ deletedAt: null })
        .where(and(inArray(sectionTemplates.id, sectionIds), isNotNull(sectionTemplates.deletedAt)));
    }
    for (const item of items) await audit(request, 'trash.restore', { type: item.kind, id: item.id });

    return reply.send({ success: true, data: { restored: items.length } });
  });

  /**
   * POST /trash/purge - Delete items in the trash for good
   */
  fastify.post('/purge', { preHandler: [requireAuth, canTrash] }, async (request, reply) => {
    const { items, pageIds, sectionIds } = await sortItems(request);

    if (pageIds.length > 0) await purgePages(pageIds);
    if (sectionIds.length > 0) {
      await db.delete(sectionTemplates)
        .where(and(inArray(sectionTemplates.id, sectionIds), isNotNull(sectionTemplates.deletedAt)));
    }
    for (const item of items) await audit(request, 'trash.purge', { type: item.kind, id: item.id });

    return reply.send({ success: true, data: { purged: items.length } });
  });
}
