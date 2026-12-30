// PagePress v0.0.37 - 2026-12-30
// Activity log: `audit()` is the one helper for the writes of a request, and the retention deletes old entries

import { randomUUID } from 'crypto';
import type { FastifyBaseLogger, FastifyRequest } from 'fastify';
import { lt } from 'drizzle-orm';
import { db } from './db.js';
import { activityLogs } from './schema.js';
import { env } from './env.js';

interface LogActivityOptions {
  userId: string | null;
  username: string;
  action: string;
  entityType?: string;
  entityId?: string;
  entityName?: string;
  details?: Record<string, unknown>;
  ipAddress?: string;
}

/** What a write touched. The name is for the reader of the log, so it must not be a password, a token or content */
export interface AuditTarget {
  type: string;
  id?: string | null;
  name?: string | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
let retentionTimer: ReturnType<typeof setInterval> | null = null;

/**
 * Log a user activity to the database.
 * Non-blocking — errors are silently caught so logging never disrupts the request.
 */
export async function logActivity(options: LogActivityOptions): Promise<void> {
  try {
    await db.insert(activityLogs).values({
      id: randomUUID(),
      userId: options.userId,
      username: options.username,
      action: options.action,
      entityType: options.entityType ?? null,
      entityId: options.entityId ?? null,
      entityName: options.entityName ?? null,
      details: options.details ?? null,
      ipAddress: options.ipAddress ?? null,
      createdAt: new Date(),
    });
  } catch {
    // Silently fail — activity logging should never break the request
  }
}

/**
 * Record a write made by a request. `action` is "<area>.<verb>", for example "page.publish".
 * Autosaves are not written with this helper: only what a person decides to do is logged.
 */
export async function audit(
  request: FastifyRequest,
  action: string,
  target: AuditTarget,
  details?: Record<string, unknown>,
): Promise<void> {
  await logActivity({
    userId: request.user?.id ?? null,
    username: request.user?.username ?? 'system',
    action,
    entityType: target.type,
    entityId: target.id ?? undefined,
    entityName: target.name ?? undefined,
    details,
    ipAddress: request.ip,
  });
}

/**
 * Delete the entries older than the retention. Returns how many were deleted
 */
export async function pruneActivityLogs(now: Date = new Date(), days: number = env.ACTIVITY_LOG_DAYS): Promise<number> {
  const cutoff = new Date(now.getTime() - days * DAY_MS);
  const result = await db.delete(activityLogs).where(lt(activityLogs.createdAt, cutoff));
  return result.rowsAffected;
}

/**
 * Delete old entries at start and then once a day
 */
export function startActivityLogRetention(logger?: Pick<FastifyBaseLogger, 'info' | 'error'>): void {
  if (retentionTimer) return;

  const run = async () => {
    try {
      const deleted = await pruneActivityLogs();
      if (deleted > 0) logger?.info(`Activity log: removed ${deleted} entries older than ${env.ACTIVITY_LOG_DAYS} days`);
    } catch (error) {
      logger?.error(error, 'Activity log cleanup failed');
    }
  };

  void run();
  retentionTimer = setInterval(run, DAY_MS);
  // Don't prevent process exit
  retentionTimer.unref();
}

export function stopActivityLogRetention(): void {
  if (retentionTimer) clearInterval(retentionTimer);
  retentionTimer = null;
}
