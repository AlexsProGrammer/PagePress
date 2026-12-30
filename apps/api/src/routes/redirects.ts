// PagePress v0.0.36 - 2026-12-30
// Redirects of old addresses, and the addresses that visitors asked for and that do not exist

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { and, asc, count, desc, eq } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { isReservedAddress } from '@pagepress/types';
import { db } from '../lib/db.js';
import { notFoundPaths, pages, redirects } from '../lib/schema.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { logActivity } from '../lib/activity-log.js';

/** Letters, digits and a few signs per part, no trailing slash. Old addresses can contain more than slugs */
const ADDRESS = /^\/[\w.~%-]+(?:\/[\w.~%-]+)*$/;
const FOLLOWED_AT_MOST = 20;

const fromSchema = z.string().max(300).regex(ADDRESS, 'Enter an address such as /old-page');
const toSchema = z.string().max(300).refine((value) => value === '/' || ADDRESS.test(value), 'Enter an address such as /new-page or /');

const createRedirectSchema = z.strictObject({
  fromPath: fromSchema,
  toPath: toSchema,
  status: z.union([z.literal(301), z.literal(302)]).optional().default(301),
});

const updateRedirectSchema = z.strictObject({
  fromPath: fromSchema.optional(),
  toPath: toSchema.optional(),
  status: z.union([z.literal(301), z.literal(302)]).optional(),
});

const listSchema = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(50),
});

const notFoundSchema = z.object({
  limit: z.coerce.number().int().positive().max(100).optional().default(50),
});

/**
 * Check a redirect before it is stored. Returns the target with the redirects behind it followed, so that
 * a visitor is sent to the end of the chain in one step
 */
async function checkRedirect(fromPath: string, toPath: string, ownId?: string): Promise<string> {
  if (fromPath === toPath) throw badRequest('The old and the new address are the same');
  if (isReservedAddress(fromPath)) throw badRequest(`The address ${fromPath} is reserved by PagePress`);

  const [live] = await db
    .select({ id: pages.id })
    .from(pages)
    .where(and(eq(pages.path, fromPath), eq(pages.published, true)))
    .limit(1);
  if (live) throw conflict(`A page is live at ${fromPath}. Choose another old address`);

  const [existing] = await db.select({ id: redirects.id }).from(redirects).where(eq(redirects.fromPath, fromPath)).limit(1);
  if (existing && existing.id !== ownId) throw conflict(`There is already a redirect from ${fromPath}`);

  let target = toPath;
  for (let step = 0; step < FOLLOWED_AT_MOST; step++) {
    if (target === fromPath) throw badRequest('This redirect would send visitors in a loop');
    const [next] = await db.select({ toPath: redirects.toPath }).from(redirects).where(eq(redirects.fromPath, target)).limit(1);
    if (!next) break;
    target = next.toPath;
  }
  return target;
}

/**
 * Register redirects routes. Reading needs pages.read, changing needs pages.update
 */
export async function redirectsRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /redirects - List the redirects
   */
  fastify.get('/', { preHandler: [requireAuth, requirePermission('pages.read')] }, async (request, reply) => {
    const { page, limit } = listSchema.parse(request.query);
    const total = (await db.select({ total: count() }).from(redirects))[0]?.total ?? 0;
    const rows = await db
      .select()
      .from(redirects)
      .orderBy(asc(redirects.fromPath))
      .limit(limit)
      .offset((page - 1) * limit);

    return reply.send({
      success: true,
      data: {
        redirects: rows,
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      },
    });
  });

  /**
   * GET /redirects/not-found - The addresses that visitors asked for most, which do not exist
   */
  fastify.get('/not-found', { preHandler: [requireAuth, requirePermission('pages.read')] }, async (request, reply) => {
    const { limit } = notFoundSchema.parse(request.query);
    const rows = await db
      .select()
      .from(notFoundPaths)
      .orderBy(desc(notFoundPaths.hits), desc(notFoundPaths.lastHitAt))
      .limit(limit);

    return reply.send({ success: true, data: { paths: rows } });
  });

  /**
   * POST /redirects - Send an old address to a new one
   */
  fastify.post('/', { preHandler: [requireAuth, requirePermission('pages.update')] }, async (request, reply) => {
    const { fromPath, toPath, status } = createRedirectSchema.parse(request.body);
    const target = await checkRedirect(fromPath, toPath);
    const now = new Date();
    const redirect = {
      id: randomUUID(), fromPath, toPath: target, status, hits: 0, lastHitAt: null, createdAt: now, updatedAt: now,
    };

    await db.batch([
      db.insert(redirects).values(redirect),
      // The address is handled now, so it does not stay in the list of missing ones
      db.delete(notFoundPaths).where(eq(notFoundPaths.path, fromPath)),
    ]);
    await logActivity({
      userId: request.user!.id,
      username: request.user!.username,
      action: 'redirect.create',
      entityType: 'redirect',
      entityId: redirect.id,
      entityName: fromPath,
      details: { fromPath, toPath: target, status },
      ipAddress: request.ip,
    });

    return reply.status(201).send({ success: true, data: { redirect } });
  });

  /**
   * PUT /redirects/:id - Change the addresses or the status of a redirect
   */
  fastify.put('/:id', { preHandler: [requireAuth, requirePermission('pages.update')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const updates = updateRedirectSchema.parse(request.body);

    const [current] = await db.select().from(redirects).where(eq(redirects.id, id)).limit(1);
    if (!current) throw notFound('Redirect not found');

    const fromPath = updates.fromPath ?? current.fromPath;
    const toPath = await checkRedirect(fromPath, updates.toPath ?? current.toPath, id);
    const status = updates.status ?? current.status;
    const now = new Date();

    await db.update(redirects).set({ fromPath, toPath, status, updatedAt: now }).where(eq(redirects.id, id));
    await logActivity({
      userId: request.user!.id,
      username: request.user!.username,
      action: 'redirect.update',
      entityType: 'redirect',
      entityId: id,
      entityName: fromPath,
      details: { fromPath, toPath, status },
      ipAddress: request.ip,
    });

    const [redirect] = await db.select().from(redirects).where(eq(redirects.id, id)).limit(1);
    return reply.send({ success: true, data: { redirect } });
  });

  /**
   * DELETE /redirects/:id - Remove a redirect. The old address then answers 404 again
   */
  fastify.delete('/:id', { preHandler: [requireAuth, requirePermission('pages.update')] }, async (request, reply) => {
    const { id } = request.params as { id: string };

    const [current] = await db.select().from(redirects).where(eq(redirects.id, id)).limit(1);
    if (!current) throw notFound('Redirect not found');

    await db.delete(redirects).where(eq(redirects.id, id));
    await logActivity({
      userId: request.user!.id,
      username: request.user!.username,
      action: 'redirect.delete',
      entityType: 'redirect',
      entityId: id,
      entityName: current.fromPath,
      details: { fromPath: current.fromPath, toPath: current.toPath },
      ipAddress: request.ip,
    });

    return reply.send({ success: true, data: { message: 'Redirect deleted' } });
  });
}
