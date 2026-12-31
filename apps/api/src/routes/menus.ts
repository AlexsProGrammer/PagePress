// Navigation menus. Changing needs menus.update. Choosing one in the builder needs pages.read

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { and, asc, eq, isNull, like } from 'drizzle-orm';
import { contentPermission, menuNameSchema, menuSaveSchema, type MenuTarget, type Permission } from '@pagepress/types';
import { db } from '../lib/db.js';
import { contentTypes, entries, pages } from '../lib/schema.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { audit } from '../lib/activity-log.js';
import { createMenu, deleteMenu, getMenu, listMenus, saveMenu, visibleMenu } from '../lib/menus.js';

const idSchema = z.strictObject({ id: z.string().max(100) });
const createSchema = z.strictObject({ name: menuNameSchema });
const searchSchema = z.strictObject({ q: z.string().max(100).default('') });

const FOUND = 10;

export async function menusRoutes(fastify: FastifyInstance): Promise<void> {
  const read = { preHandler: [requireAuth, requirePermission('pages.read')] };
  const write = { preHandler: [requireAuth, requirePermission('menus.update')] };

  fastify.get('/', read, async (_request, reply) => reply.send({ success: true, data: { menus: await listMenus() } }));

  /**
   * GET /menus/targets - Pages and entries that an entry can point to, only of the kinds the user may read
   */
  fastify.get('/targets', write, async (request, reply) => {
    const { q } = searchSchema.parse(request.query);
    const permissions: readonly Permission[] = request.user!.permissions;
    const pattern = `%${q}%`;
    const found: Array<MenuTarget & { kind: string }> = [];

    if (permissions.includes('pages.read')) {
      const rows = await db.select({
        id: pages.id, title: pages.title, path: pages.path, published: pages.published, isHomepage: pages.isHomepage,
      }).from(pages)
        .where(and(eq(pages.type, 'page'), isNull(pages.deletedAt), like(pages.title, pattern)))
        .orderBy(asc(pages.title)).limit(FOUND);
      found.push(...rows.map((row) => ({
        type: 'page' as const, id: row.id, title: row.title, kind: 'Page',
        path: row.isHomepage ? '/' : row.path ?? '', status: row.published ? 'live' as const : 'offline' as const,
      })));
    }
    const types = await db.select({ id: contentTypes.id, slug: contentTypes.slug, name: contentTypes.name }).from(contentTypes);
    for (const type of types) {
      if (!permissions.includes(contentPermission(type.slug, 'read') as Permission)) continue;
      const rows = await db.select({ id: entries.id, title: entries.title, path: entries.path, published: entries.published })
        .from(entries)
        .where(and(eq(entries.typeId, type.id), isNull(entries.deletedAt), like(entries.title, pattern)))
        .orderBy(asc(entries.title)).limit(FOUND);
      found.push(...rows.map((row) => ({
        type: 'entry' as const, id: row.id, title: row.title, kind: type.name,
        path: row.path ?? '', status: row.published && row.path ? 'live' as const : 'offline' as const,
      })));
    }
    return reply.send({ success: true, data: { targets: found } });
  });

  fastify.post('/', write, async (request, reply) => {
    const { name } = createSchema.parse(request.body);
    const id = await createMenu(name);
    await audit(request, 'menu.create', { type: 'menu', id, name });
    return reply.status(201).send({ success: true, data: { menu: await getMenu(id) } });
  });

  fastify.get('/:id', write, async (request, reply) => {
    const { id } = idSchema.parse(request.params);
    return reply.send({ success: true, data: { menu: await getMenu(id) } });
  });

  /**
   * GET /menus/:id/preview - What a visitor sees of a menu, for the builder's canvas
   */
  fastify.get('/:id/preview', read, async (request, reply) => {
    const { id } = idSchema.parse(request.params);
    const menu = await visibleMenu(id, { loggedIn: false, role: 'visitor', isHomepage: false });
    return reply.send({ success: true, data: { items: menu?.items ?? [] } });
  });

  /**
   * PUT /menus/:id - Save the whole menu
   */
  fastify.put('/:id', write, async (request, reply) => {
    const { id } = idSchema.parse(request.params);
    const input = menuSaveSchema.parse(request.body);
    await saveMenu(id, input);
    await audit(request, 'menu.update', { type: 'menu', id, name: input.name });
    return reply.send({ success: true, data: { menu: await getMenu(id) } });
  });

  fastify.delete('/:id', write, async (request, reply) => {
    const { id } = idSchema.parse(request.params);
    const { name } = await deleteMenu(id);
    await audit(request, 'menu.delete', { type: 'menu', id, name });
    return reply.send({ success: true, data: { message: 'Menu deleted' } });
  });
}
