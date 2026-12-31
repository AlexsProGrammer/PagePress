// Errors that the pages of logged-in users report about managed scripts

import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../lib/db.js';
import { scripts } from '../lib/schema.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { recordScriptError } from '../lib/script-errors.js';

const errorSchema = z.strictObject({
  scriptId: z.string().max(100),
  message: z.string().max(500),
  line: z.number().int().min(0).max(1_000_000),
  page: z.string().max(300).startsWith('/'),
});

/**
 * Any role that reads pages: the page reports by itself, so it is not written to the activity log
 */
export async function scriptErrorRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.post('/', {
    preHandler: [requireAuth, requirePermission('pages.read')],
    bodyLimit: 4096,
  }, async (request, reply) => {
    const error = errorSchema.parse(request.body);
    const [row] = await db.select({ id: scripts.id }).from(scripts).where(eq(scripts.id, error.scriptId));
    if (row) await recordScriptError(row.id, error);
    return reply.send({ success: true, data: {} });
  });
}
