// Managing webhooks in the admin. Everything needs api.manage

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { webhookInputSchema } from '@pagepress/types';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { audit } from '../lib/activity-log.js';
import { createWebhook, deleteWebhook, listDeliveries, listWebhooks, sendAgain, updateWebhook } from '../lib/webhooks.js';

const id = z.string().min(1).max(100);
const params = z.strictObject({ id });

export async function webhooksRoutes(fastify: FastifyInstance): Promise<void> {
  const manage = { preHandler: [requireAuth, requirePermission('api.manage')] };

  fastify.get('/', manage, async (_request, reply) => reply.send({ success: true, data: { webhooks: await listWebhooks() } }));

  /** The secret is in this answer and nowhere else */
  fastify.post('/', manage, async (request, reply) => {
    const input = webhookInputSchema.parse(request.body);
    const created = await createWebhook(request.user!, input);
    await audit(request, 'webhook.create', { type: 'webhook', id: created.id, name: input.name }, { events: input.events });
    return reply.status(201).header('Cache-Control', 'no-store').send({ success: true, data: created });
  });

  fastify.put('/:id', manage, async (request, reply) => {
    const { id: webhookId } = params.parse(request.params);
    const input = webhookInputSchema.parse(request.body);
    await updateWebhook(request.user!, webhookId, input);
    await audit(request, 'webhook.update', { type: 'webhook', id: webhookId, name: input.name }, { events: input.events });
    return reply.send({ success: true, data: { message: 'Saved' } });
  });

  fastify.delete('/:id', manage, async (request, reply) => {
    const { id: webhookId } = params.parse(request.params);
    await audit(request, 'webhook.delete', { type: 'webhook', id: webhookId, name: await deleteWebhook(webhookId) });
    return reply.send({ success: true, data: { message: 'Webhook deleted' } });
  });

  fastify.get('/:id/deliveries', manage, async (request, reply) => {
    const { id: webhookId } = params.parse(request.params);
    return reply.send({ success: true, data: { deliveries: await listDeliveries(webhookId) } });
  });

  fastify.post('/:id/deliveries/:deliveryId/resend', manage, async (request, reply) => {
    const { id: webhookId, deliveryId } = z.strictObject({ id, deliveryId: id }).parse(request.params);
    await sendAgain(webhookId, deliveryId);
    await audit(request, 'webhook.resend', { type: 'webhook', id: webhookId }, { deliveryId });
    return reply.send({ success: true, data: { message: 'It is sent again' } });
  });
}
