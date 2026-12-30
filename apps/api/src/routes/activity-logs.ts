// PagePress v0.0.37 - 2026-12-30
// Activity logs routes — read-only listing for admins

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { desc, eq, gte, like, lt, sql, and } from 'drizzle-orm';
import { db } from '../lib/db.js';
import { activityLogs } from '../lib/schema.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

const listLogsSchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  action: z.string().optional(),
  userId: z.string().optional(),
  /** The area of the change: page, media, settings and so on */
  entityType: z.string().optional(),
  /** Days are whole dates, YYYY-MM-DD. Both ends are included */
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});

/** Start of a day in UTC, and the start of the day after it */
function dayBounds(from?: string, to?: string): { start?: Date; end?: Date } {
  const start = from ? new Date(`${from}T00:00:00.000Z`) : undefined;
  const end = to ? new Date(new Date(`${to}T00:00:00.000Z`).getTime() + 24 * 60 * 60 * 1000) : undefined;
  return { start, end };
}

export async function activityLogsRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /activity-logs - List activity logs
   */
  fastify.get('/', { preHandler: [requireAuth, requirePermission('logs.read')] }, async (request, reply) => {
    const { page, limit, action, userId, entityType, from, to } = listLogsSchema.parse(request.query);
    const offset = (page - 1) * limit;

    const conditions = [];
    if (action) conditions.push(like(activityLogs.action, `%${action}%`));
    if (userId) conditions.push(eq(activityLogs.userId, userId));
    if (entityType) conditions.push(eq(activityLogs.entityType, entityType));
    const { start, end } = dayBounds(from, to);
    if (start) conditions.push(gte(activityLogs.createdAt, start));
    if (end) conditions.push(lt(activityLogs.createdAt, end));

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [logs, countResult] = await Promise.all([
      db
        .select()
        .from(activityLogs)
        .where(whereClause)
        .orderBy(desc(activityLogs.createdAt))
        .limit(limit)
        .offset(offset),
      db
        .select({ count: sql<number>`count(*)` })
        .from(activityLogs)
        .where(whereClause),
    ]);

    const total = countResult[0]?.count ?? 0;

    return reply.send({
      success: true,
      data: {
        logs,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      },
    });
  });
}
