// "Who can see this" of pages and entries. Media has its own route, since its file moves

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { accessSchema, contentPermission, type Permission } from '@pagepress/types';
import { db } from '../lib/db.js';
import { entries, pages } from '../lib/schema.js';
import { getTypeById } from '../lib/content-types.js';
import { listGroups } from '../lib/members.js';
import { requireAuth, requireContent, requirePermission } from '../middleware/auth.js';
import { assertPermissions } from '../lib/permissions.js';
import { audit } from '../lib/activity-log.js';
import { notFound } from '../lib/errors.js';

const params = z.strictObject({ id: z.string().max(100) });
const body = z.strictObject({ access: accessSchema.nullable() });

export async function accessRoutes(fastify: FastifyInstance): Promise<void> {
  // The groups to choose from, without the members
  fastify.get('/access-groups', {
    preHandler: [requireAuth, requireContent(['publish', 'read'], 'pages.read', 'media.read', 'types.manage', 'members.read')],
  }, async (_request, reply) => reply.send({
    success: true, data: { groups: (await listGroups()).map(({ id, name }) => ({ id, name })) },
  }));

  // Making something visible to everyone is publishing it
  fastify.put('/pages/:id/access', { preHandler: [requireAuth, requirePermission('pages.publish')] }, async (request, reply) => {
    const { id } = params.parse(request.params);
    const { access } = body.parse(request.body);
    const [page] = await db.select({ title: pages.title }).from(pages).where(eq(pages.id, id));
    if (!page) throw notFound('Page not found');
    await db.update(pages).set({ access }).where(eq(pages.id, id));
    await audit(request, 'page.access', { type: 'page', id, name: page.title }, { access });
    return reply.send({ success: true, data: { access } });
  });

  fastify.put('/entries/:id/access', { preHandler: [requireAuth, requireContent('publish')] }, async (request, reply) => {
    const { id } = params.parse(request.params);
    const { access } = body.parse(request.body);
    const [entry] = await db.select({ title: entries.title, typeId: entries.typeId }).from(entries).where(eq(entries.id, id));
    if (!entry) throw notFound('Entry not found');
    assertPermissions(request.user!, contentPermission((await getTypeById(entry.typeId)).slug, 'publish') as Permission);
    await db.update(entries).set({ access }).where(eq(entries.id, id));
    await audit(request, 'entry.access', { type: 'entry', id, name: entry.title }, { access });
    return reply.send({ success: true, data: { access } });
  });
}
