// The data of the dashboard widgets. Each widget has its own route, which checks its own permission

import type { FastifyInstance } from 'fastify';
import { and, count, desc, eq, gte, inArray, isNotNull, isNull, ne, notExists, or, sql, type SQL } from 'drizzle-orm';
import { contentPermission, type AttentionItem, type ChecklistItem, type DashboardPage, type Permission } from '@pagepress/types';
import { db } from '../lib/db.js';
import { entries, media, notFoundPaths, pages, redirects, users } from '../lib/schema.js';
import { currentBackupPaths, listBackups } from '../lib/backup.js';
import { getSettings } from '../lib/settings-service.js';
import { failedJobs } from '../lib/jobs.js';
import { listTypes } from '../lib/content-types.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

const PAGES_SHOWN = 5;
/** A 404 counts as frequent from this many visits */
const FREQUENT_404_HITS = 5;
const BACKUP_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const IMPRINT_SLUGS = ['imprint', 'impressum', 'legal-notice'];
const PRIVACY_SLUGS = ['privacy', 'privacy-policy', 'datenschutz', 'datenschutzerklaerung'];

async function listPages(where: SQL | undefined, editedAt: SQL<number>): Promise<DashboardPage[]> {
  const rows = await db
    .select({
      id: pages.id,
      title: pages.title,
      type: pages.type,
      published: pages.published,
      hasDraft: sql<boolean>`${pages.draftJson} IS NOT NULL`.mapWith(Boolean),
      editedAt,
    })
    .from(pages)
    .where(and(ne(pages.type, 'template'), isNull(pages.deletedAt), where))
    .orderBy(desc(editedAt))
    .limit(PAGES_SHOWN);

  // The columns hold seconds
  return rows.map((row) => ({
    ...row,

    editedAt: new Date(row.editedAt * 1000).toISOString(),
  }));
}

/** Entries of the types that the user may do `action` with */
async function listOwnEntries(
  permissions: readonly Permission[], action: 'read' | 'update', where: SQL | undefined, editedAt: SQL<number>,
): Promise<DashboardPage[]> {
  const types = (await listTypes()).filter((type) => permissions.includes(contentPermission(type.slug, action) as Permission));
  if (types.length === 0) return [];
  const rows = await db
    .select({
      id: entries.id,
      title: entries.title,
      typeId: entries.typeId,
      published: entries.published,
      hasDraft: sql<boolean>`(${entries.draftJson} IS NOT NULL OR ${entries.draftData} IS NOT NULL)`.mapWith(Boolean),
      editedAt,
    })
    .from(entries)
    .where(and(isNull(entries.deletedAt), inArray(entries.typeId, types.map((type) => type.id)), where))
    .orderBy(desc(editedAt))
    .limit(PAGES_SHOWN);
  return rows.map(({ typeId, ...row }) => ({
    ...row,
    type: types.find((type) => type.id === typeId)!.slug,
    editedAt: new Date(row.editedAt * 1000).toISOString(),
  }));
}

const newest = (lists: DashboardPage[][]) =>
  lists.flat().sort((a, b) => b.editedAt.localeCompare(a.editedAt)).slice(0, PAGES_SHOWN);

async function findPage(where: SQL | undefined): Promise<string | null> {
  const [row] = await db.select({ id: pages.id }).from(pages).where(where).limit(1);
  return row?.id ?? null;
}

async function checklist(): Promise<ChecklistItem[]> {
  const settings = await getSettings();
  const [homepage] = await db
    .select({ id: pages.id, published: pages.published, savedBy: pages.draftSavedBy })
    .from(pages)
    .where(eq(pages.isHomepage, true))
    .limit(1);

  const template = (type: 'header' | 'footer') =>
    findPage(and(eq(pages.type, 'template'), eq(pages.templateType, type), eq(pages.published, true)));
  const published = (slugs: string[]) =>
    findPage(and(eq(pages.type, 'page'), eq(pages.published, true), inArray(pages.slug, slugs)));

  const [header, footer, imprint, privacy] = await Promise.all([
    template('header'), template('footer'), published(IMPRINT_SLUGS), published(PRIVACY_SLUGS),
  ]);
  const found = (id: ChecklistItem['id'], targetId: string | null): ChecklistItem => ({ id, done: targetId !== null, targetId });

  return [
    { id: 'logo', done: settings.logoUrl !== '', targetId: null },
    { id: 'favicon', done: settings.faviconUrl !== '', targetId: null },
    // The homepage from the setup counts once somebody has changed it
    { id: 'homepage', done: !!homepage?.published && homepage.savedBy !== null, targetId: homepage?.id ?? null },
    found('header', header),
    found('footer', footer),
    found('imprint', imprint),
    found('privacy', privacy),
    { id: 'indexing', done: settings.allowIndexing, targetId: null },
  ];
}

/** Addresses that are opened often, do not exist and have no redirect */
async function frequentNotFound(): Promise<AttentionItem | null> {
  const addresses = await db
    .select({ path: notFoundPaths.path, hits: notFoundPaths.hits })
    .from(notFoundPaths)
    .where(and(
      gte(notFoundPaths.hits, FREQUENT_404_HITS),
      notExists(db.select({ id: redirects.id }).from(redirects).where(eq(redirects.fromPath, notFoundPaths.path))),
    ))
    .orderBy(desc(notFoundPaths.hits))
    .limit(3);
  return addresses.length > 0 ? { kind: 'notFound', addresses } : null;
}

async function missingAltText(): Promise<AttentionItem | null> {
  const [row] = await db
    .select({ total: count() })
    .from(media)
    .where(and(sql`${media.mimeType} LIKE 'image/%'`, or(isNull(media.altText), eq(media.altText, ''))));
  return row && row.total > 0 ? { kind: 'missingAltText', count: row.total } : null;
}

/** A new site gets the same seven days before it is told that there is no backup */
async function overdueBackup(now = Date.now()): Promise<AttentionItem | null> {
  const [latest] = await listBackups(currentBackupPaths());
  let since = latest?.createdAt;
  if (!since) {
    const [first] = await db.select({ createdAt: users.createdAt }).from(users).orderBy(users.createdAt).limit(1);
    since = first?.createdAt;
  }
  if (!since || now - since.getTime() < BACKUP_MAX_AGE_MS) return null;
  return { kind: 'noBackup', lastBackupAt: latest?.createdAt.toISOString() ?? null };
}

async function givenUpJobs(): Promise<AttentionItem | null> {
  const failed = await failedJobs();
  return failed.length > 0 ? { kind: 'failedJobs', count: failed.length, lastError: failed[0]!.lastError } : null;
}

export async function dashboardRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /dashboard/recent - The pages that the user edited last
   */
  fastify.get('/recent', { preHandler: [requireAuth, requirePermission('pages.update')] }, async (request, reply) => {
    const userId = request.user!.id;
    const mine = or(
      eq(pages.draftSavedBy, userId),
      and(isNull(pages.draftSavedBy), eq(pages.authorId, userId)),
    );
    const editedAt = sql<number>`COALESCE(${pages.draftSavedAt}, ${pages.createdAt})`;
    const myEntries = or(eq(entries.draftSavedBy, userId), and(isNull(entries.draftSavedBy), eq(entries.authorId, userId)));
    const pagesAndEntries = [
      await listPages(mine, editedAt),
      await listOwnEntries(request.user!.permissions, 'update', myEntries, sql<number>`COALESCE(${entries.draftSavedAt}, ${entries.createdAt})`),
    ];
    return reply.send({ success: true, data: { pages: newest(pagesAndEntries) } });
  });

  /**
   * GET /dashboard/drafts - Pages with changes that are not on the website, and pages never published
   */
  fastify.get('/drafts', { preHandler: [requireAuth, requirePermission('pages.read')] }, async (request, reply) => {
    const unpublished = or(isNotNull(pages.draftJson), eq(pages.published, false));
    const editedAt = sql<number>`${pages.updatedAt}`;
    const unpublishedEntries = or(isNotNull(entries.draftJson), isNotNull(entries.draftData), eq(entries.published, false));
    const lists = [
      await listPages(unpublished, editedAt),
      await listOwnEntries(request.user!.permissions, 'read', unpublishedEntries, sql<number>`${entries.updatedAt}`),
    ];
    return reply.send({ success: true, data: { pages: newest(lists) } });
  });

  /**
   * GET /dashboard/checklist - What a new site still needs
   */
  fastify.get('/checklist', { preHandler: [requireAuth, requirePermission('settings.update')] }, async (_request, reply) => {
    return reply.send({ success: true, data: { items: await checklist() } });
  });

  /**
   * GET /dashboard/attention - Problems, only those the user may see. Often empty
   */
  fastify.get('/attention', { preHandler: [requireAuth] }, async (request, reply) => {
    const { permissions, role } = request.user!;
    const found = await Promise.all([
      permissions.includes('pages.read') ? frequentNotFound() : null,
      permissions.includes('media.read') ? missingAltText() : null,
      // Backups are for super admins only
      role === 'super_admin' ? overdueBackup() : null,
      role === 'super_admin' ? givenUpJobs() : null,
    ]);
    return reply.send({ success: true, data: { items: found.filter((item) => item !== null) } });
  });
}
