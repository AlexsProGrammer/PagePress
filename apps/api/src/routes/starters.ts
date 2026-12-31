// The starter layouts. They are part of PagePress and hold no data of the site, so the list and the
// previews are also open to the first setup, before there is an account

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { STARTER_ID, STARTER_VARIABLE_LABELS } from '@pagepress/types';
import { requireAuth, requireAnyPermission } from '../middleware/auth.js';
import { notFound } from '../lib/errors.js';
import { listStarters, starterContent, starterDocument } from '../lib/starters/index.js';
import { renderElementPage } from '../lib/page-renderer.js';

const paramsSchema = z.strictObject({ id: z.string().regex(STARTER_ID).max(64) });

const valuesSchema = z.strictObject({
  variables: z.strictObject(
    Object.fromEntries(Object.keys(STARTER_VARIABLE_LABELS).map((name) => [name, z.string().max(200).optional()])),
  ).optional(),
});

export async function startersRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get('/', async (_request, reply) => reply.send({ success: true, data: { starters: listStarters() } }));

  fastify.get('/:id/preview', async (request, reply) => {
    const { id } = paramsSchema.parse(request.params);
    const content = starterDocument(id);
    if (!content) throw notFound('Starter layout not found');
    return reply
      .header('Cache-Control', 'no-store')
      .header('X-Robots-Tag', 'noindex, nofollow')
      .type('text/html')
      .send(await renderElementPage(content, 'Preview'));
  });

  // Nothing is stored here: the page or the builder saves the content with its own permission check
  fastify.post('/:id/content', { preHandler: [requireAuth, requireAnyPermission('pages.create', 'pages.update', 'templates.create')] }, async (request, reply) => {
    const { id } = paramsSchema.parse(request.params);
    const { variables } = valuesSchema.parse(request.body ?? {});
    const starter = starterContent(id, variables as Record<string, string> | undefined);
    if (!starter) throw notFound('Starter layout not found');
    return reply.send({ success: true, data: starter });
  });
}
