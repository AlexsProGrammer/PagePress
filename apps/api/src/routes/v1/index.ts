// The public API under /api/v1, separate from the admin API, which may change at any time.
// Only API keys, sent in a header: cookies are not looked at, so no other site can act as anybody

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { HookAbort } from '@pagepress/plugin-sdk';
import { loginWithKey } from '../../lib/api-keys.js';
import { AppError, formatZodError, notFound, tooManyRequests, unauthorized } from '../../lib/errors.js';
import { pluginApiRoutes } from '../plugin-api.js';
import { register } from './framework.js';
import { docsPage, openapi } from './openapi.js';
import { resourceRoutes } from './resources.js';

const WINDOW_MS = 60_000;
/** Wrong keys an address may send in a minute */
const WRONG_KEYS = 30;

const CODES: Record<number, string> = { 400: 'bad_request', 401: 'unauthorized', 403: 'forbidden', 404: 'not_found', 409: 'conflict', 413: 'too_large', 422: 'refused', 429: 'rate_limited' };

function sendError(reply: FastifyReply, status: number, message: string, details?: unknown) {
  return reply.status(status).send({ error: { code: CODES[status] ?? 'internal', message, ...(details ? { details } : {}) } });
}

/** A fixed window per key or address, in memory */
function counter() {
  const windows = new Map<string, { until: number; count: number }>();
  return {
    state(id: string, now = Date.now()) {
      let window = windows.get(id);
      if (!window || window.until <= now) {
        if (windows.size > 10_000) windows.clear();
        window = { until: now + WINDOW_MS, count: 0 };
        windows.set(id, window);
      }
      return window;
    },
  };
}

export async function publicApiRoutes(fastify: FastifyInstance): Promise<void> {
  const used = counter();
  const wrong = counter();

  fastify.setErrorHandler((error: Error & { statusCode?: number }, request, reply) => {
    if (error instanceof z.ZodError) return sendError(reply, 400, formatZodError(error), error.flatten().fieldErrors);
    if (error instanceof HookAbort) return sendError(reply, 422, error.message);
    if (error instanceof AppError) return sendError(reply, error.statusCode, error.message, error.details);
    const status = error.statusCode ?? 500;
    if (status < 500) return sendError(reply, status, error.message);
    request.log.error(error, 'Unhandled error');
    return sendError(reply, 500, 'Internal server error');
  });

  async function authenticate(request: FastifyRequest, reply: FastifyReply) {
    const bad = wrong.state(request.ip);
    if (bad.count >= WRONG_KEYS) throw tooManyRequests();
    const secret = /^Bearer (\S+)$/.exec(request.headers.authorization ?? '')?.[1];
    const login = secret ? await loginWithKey(secret) : null;
    if (!login) {
      bad.count++;
      throw unauthorized('Send a valid API key as "Authorization: Bearer pp_…"');
    }
    const window = used.state(login.key.id);
    window.count++;
    const left = Math.max(0, login.key.rateLimit - window.count);
    reply.header('X-RateLimit-Limit', login.key.rateLimit).header('X-RateLimit-Remaining', left).header('Cache-Control', 'private, no-store');
    if (window.count > login.key.rateLimit) {
      reply.header('Retry-After', Math.ceil((window.until - Date.now()) / 1000));
      throw tooManyRequests();
    }
    request.user = login.user;
  }

  // The description of the API holds nothing of the site, so it needs no key
  fastify.get('/openapi.json', async (_request, reply) => reply.send(openapi(resourceRoutes)));
  fastify.get('/docs', async (_request, reply) => reply.type('text/html').send(docsPage(resourceRoutes)));

  await fastify.register(async function withKey(scope) {
    scope.addHook('onRequest', authenticate);
    register(scope, resourceRoutes);
    await scope.register(pluginApiRoutes, { prefix: '/x', external: true });
    scope.route({ method: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], url: '/*', handler: async () => { throw notFound('There is no such route'); } });
  });
}
