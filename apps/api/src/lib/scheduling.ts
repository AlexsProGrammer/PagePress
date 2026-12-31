// Scheduled publishing: `scheduledAt` of a page or entry says when, and one job per page or entry does it

import { and, eq, isNull } from 'drizzle-orm';
import { parseWallTime, zonedToUtc } from '@pagepress/types';
import { db } from './db.js';
import { entries, pages, users } from './schema.js';
import { getEntry, publishEntry } from './entries.js';
import { contentPermission, type Permission } from '@pagepress/types';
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
export async function schedulePage(pageId: string, userId: string, at: string | null, table: typeof pages = pages): Promise<Date | null> {
  if (at === null) {
    await db.update(table).set({ scheduledAt: null }).where(eq(table.id, pageId));
    return null;
  }
  const when = zonedToUtc(parseWallTime(at), (await getSettings()).timezone);
  if (when.getTime() <= Date.now()) throw badRequest('Choose a time in the future', { at: ['Choose a time in the future'] });
  await db.update(table).set({ scheduledAt: when }).where(eq(table.id, pageId));
  await addJob(JOB, { pageId, userId } satisfies Payload, { runAt: when, uniqueKey: `publish:${pageId}` });
  return when;
}

/** Does nothing when the schedule was cancelled, moved or done already */
async function publishScheduled(payload: unknown, runAt: Date): Promise<void> {
  const { pageId, userId } = payload as Payload;
  let [page] = await db.select().from(pages).where(and(eq(pages.id, pageId), isNull(pages.deletedAt)));
  const [entry] = page ? [] : await db.select({ id: entries.id }).from(entries).where(and(eq(entries.id, pageId), isNull(entries.deletedAt)));
  const loaded = entry ? await getEntry(entry.id) : undefined;
  if (loaded) page = loaded as unknown as typeof page;
  if (!page?.scheduledAt || page.scheduledAt > runAt) return;

  const [user] = await db
    .select({ id: users.id, username: users.username, email: users.email, role: users.role, roleId: users.roleId, createdAt: users.createdAt })
    .from(users).where(eq(users.id, userId));
  const role = user ? await resolveRole(user) : null;
  const needed = loaded ? contentPermission(loaded.type, 'publish') as Permission : 'pages.publish';
  if (!user || !role?.permissions.includes(needed)) {
    throw new Error(`"${page.title}" was not published: whoever scheduled it may not publish any more`);
  }
  if (loaded) await publishEntry({ ...user, ...role }, loaded);
  else await publishPage({ ...user, ...role }, page!);
}

export function defineSchedulingJob(): void {
  defineJob(JOB, { handler: (payload, job) => publishScheduled(payload, job.runAt) });
}
