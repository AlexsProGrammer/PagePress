// Managing API keys in the admin. Everything needs api.manage

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { apiKeyInputSchema } from '@pagepress/types';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { audit } from '../lib/activity-log.js';
import { createApiKey, deleteApiKey, grantablePermissions, listApiKeys } from '../lib/api-keys.js';

export async function apiKeysRoutes(fastify: FastifyInstance): Promise<void> {
  const manage = { preHandler: [requireAuth, requirePermission('api.manage')] };

  fastify.get('/', manage, async (request, reply) => reply.send({
    success: true, data: { keys: await listApiKeys(), available: grantablePermissions(request.user!) },
  }));

  /** The key is in the answer and nowhere else, never again */
  fastify.post('/', manage, async (request, reply) => {
    const input = apiKeyInputSchema.parse(request.body);
    const { id, key } = await createApiKey(request.user!, input);
    await audit(request, 'api_key.create', { type: 'api_key', id, name: input.name }, { permissions: input.permissions });
    return reply.status(201).header('Cache-Control', 'no-store').send({ success: true, data: { id, key } });
  });

  fastify.delete('/:id', manage, async (request, reply) => {
    const { id } = z.strictObject({ id: z.string().max(100) }).parse(request.params);
    await audit(request, 'api_key.delete', { type: 'api_key', id, name: await deleteApiKey(id) });
    return reply.send({ success: true, data: { message: 'Key deleted' } });
  });
}
