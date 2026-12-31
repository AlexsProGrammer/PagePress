// PagePress v0.0.39 - 2026-12-31

import type { FastifyInstance, FastifyPluginOptions } from 'fastify';
import { APP_VERSION } from '../lib/version.js';
import { env } from '../lib/env.js';
import { checkDatabaseHealth } from '../lib/db.js';
import { getSessionUser } from '../lib/auth.js';
import { SESSION_COOKIE_NAME } from '../lib/session-cookie.js';

/**
 * Server start time for uptime calculation
 */
const serverStartTime = Date.now();

/**
 * Health check routes plugin
 */
export async function healthRoutes(
  fastify: FastifyInstance,
  _options: FastifyPluginOptions
): Promise<void> {
  /**
   * GET /health - Only the status. Uptime, memory and the database details need settings.read,
   * so that the outside cannot see how the server is doing
   */
  fastify.get('/health', async (request, reply) => {
    const start = performance.now();
    const dbHealthy = await checkDatabaseHealth();
    const responseTimeMs = Math.round((performance.now() - start) * 100) / 100;
    const status = dbHealthy ? 'ok' : 'error';
    if (!dbHealthy) reply.code(503);

    const token = request.cookies[SESSION_COOKIE_NAME];
    const found = token ? await getSessionUser(token) : null;
    // Every logged-in user sees the warning that safe mode is on
    const safeMode = found && env.PAGEPRESS_SAFE_MODE ? { safeMode: true } : {};
    if (!found?.user.permissions.includes('settings.read')) {
      return { success: dbHealthy, data: { status, ...safeMode } };
    }

    const memoryUsage = process.memoryUsage();
    return {
      success: dbHealthy,
      data: {
        status,
        ...safeMode,
        version: APP_VERSION,
        timestamp: new Date().toISOString(),
        uptime: Math.floor((Date.now() - serverStartTime) / 1000),
        responseTimeMs,
        database: {
          connected: dbHealthy,
          type: 'sqlite',
        },
        memory: {
          heapUsed: memoryUsage.heapUsed,
          heapTotal: memoryUsage.heapTotal,
          rss: memoryUsage.rss,
        },
      },
    };
  });

  /**
   * GET /health/live - Kubernetes liveness probe
   */
  fastify.get('/health/live', async (_request, reply) => {
    return reply.code(200).send({ status: 'alive' });
  });

  /**
   * GET /health/ready - Kubernetes readiness probe
   */
  fastify.get('/health/ready', async (_request, reply) => {
    const dbHealthy = await checkDatabaseHealth();

    if (!dbHealthy) {
      return reply.code(503).send({
        status: 'not ready',
        reason: 'database unavailable',
      });
    }

    return reply.code(200).send({ status: 'ready' });
  });
}
