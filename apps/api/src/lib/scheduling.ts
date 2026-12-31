// Scheduled publishing: `pages.scheduledAt` says when, and one job per page does it

import { and, eq, isNull } from 'drizzle-orm';
import { parseWallTime, zonedToUtc } from '@pagepress/types';
import { db } from './db.js';
import { pages, users } from './schema.js';
import { addJob, defineJob } from './jobs.js';
import { getSettings } from './settings-service.js';
import { publishPage } from './page-service.js';
import { resolveRole } from './permissions.js';
import { badRequest } from './errors.js';

const JOB = 'page.publish';

interface Payload {
  pageId: string;
  userId: string;
}

/** `at` is what a clock in the time zone of the site shows, or null to cancel */
export async function schedulePage(pageId: string, userId: string, at: string | null): Promise<Date | null> {
  if (at === null) {
    await db.update(pages).set({ scheduledAt: null }).where(eq(pages.id, pageId));
    return null;
  }
  const when = zonedToUtc(parseWallTime(at), (await getSettings()).timezone);
  if (when.getTime() <= Date.now()) throw badRequest('Choose a time in the future', { at: ['Choose a time in the future'] });
  await db.update(pages).set({ scheduledAt: when }).where(eq(pages.id, pageId));
  await addJob(JOB, { pageId, userId } satisfies Payload, { runAt: when, uniqueKey: `publish:${pageId}` });
  return when;
}

/** Does nothing when the schedule was cancelled, moved or done already */
async function publishScheduled(payload: unknown, runAt: Date): Promise<void> {
  const { pageId, userId } = payload as Payload;
  const [page] = await db.select().from(pages).where(and(eq(pages.id, pageId), isNull(pages.deletedAt)));
  if (!page?.scheduledAt || page.scheduledAt > runAt) return;

  const [user] = await db
    .select({ id: users.id, username: users.username, email: users.email, role: users.role, roleId: users.roleId, createdAt: users.createdAt })
    .from(users).where(eq(users.id, userId));
  const role = user ? await resolveRole(user) : null;
  if (!user || !role?.permissions.includes('pages.publish')) {
    throw new Error(`"${page.title}" was not published: whoever scheduled it may not publish any more`);
  }
  await publishPage({ ...user, ...role }, page);
}

export function defineSchedulingJob(): void {
  defineJob(JOB, { handler: (payload, job) => publishScheduled(payload, job.runAt) });
}
