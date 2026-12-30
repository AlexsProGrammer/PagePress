// PagePress v0.0.26 - 2026-12-30
// Drafts, publishing and revisions of pages and templates, under /pages/:id

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { desc, eq, sql } from 'drizzle-orm';
import type { Permission } from '@pagepress/types';
import { db } from '../lib/db.js';
import { pageRevisions, users, type Page } from '../lib/schema.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { assertPermissions } from '../lib/permissions.js';
import { logActivity } from '../lib/activity-log.js';
import { renderPage } from '../lib/page-renderer.js';
import { getSettings } from '../lib/settings-service.js';
import {
  discardDraft, getPage, getRevision, publishPage, restoreRevision, saveDraft,
  storeRevision, unpublishPage, workingContent,
} from '../lib/page-service.js';
import { CONTENT_BODY_LIMIT } from '../lib/errors.js';

const content = z.record(z.string(), z.unknown());
const version = z.number().int().positive();

const draftSchema = z.object({ contentJson: content, baseVersion: version, keepReplaced: z.boolean().optional() }).strict();
const revisionSchema = z.object({ contentJson: content }).strict();
const versionSchema = z.object({ baseVersion: version.optional() }).strict();
const previewSchema = z.object({ revision: z.string().optional() }).strict();

/** Load the page of a request. Templates also need the matching template permission */
async function loadPage(request: FastifyRequest, templatePermission: Permission): Promise<Page> {
  const { id } = request.params as { id: string };
  const page = await getPage(id);
  if (page.type === 'template') assertPermissions(request.user!, templatePermission);
  return page;
}

async function log(request: FastifyRequest, action: string, page: Page, details?: Record<string, unknown>) {
  await logActivity({
    userId: request.user!.id,
    username: request.user!.username,
    action,
    entityType: page.type === 'template' ? 'template' : 'page',
    entityId: page.id,
    entityName: page.title,
    details,
    ipAddress: request.ip,
  });
}

export async function pageVersionsRoutes(fastify: FastifyInstance): Promise<void> {
  const can = (permission: Permission) => ({ preHandler: [requireAuth, requirePermission(permission)] });

  fastify.put('/:id/draft', { ...can('pages.update'), bodyLimit: CONTENT_BODY_LIMIT }, async (request, reply) => {
    const body = draftSchema.parse(request.body);
    const page = await loadPage(request, 'templates.update');
    const { revisionCreated, ...result } = await saveDraft(request.user!, page, body);
    // Once per autosave revision, not for every save
    if (revisionCreated) await log(request, 'page.draft_save', page);

    return reply.send({ success: true, data: result });
  });

  fastify.post('/:id/publish', can('pages.publish'), async (request, reply) => {
    const { baseVersion } = versionSchema.parse(request.body ?? {});
    const page = await loadPage(request, 'templates.update');
    await publishPage(request.user!, page, baseVersion);
    await log(request, 'page.publish', page);

    return reply.send({ success: true, data: { page: await getPage(page.id) } });
  });

  fastify.post('/:id/unpublish', can('pages.publish'), async (request, reply) => {
    versionSchema.parse(request.body ?? {});
    const page = await loadPage(request, 'templates.update');
    await unpublishPage(page.id);
    await log(request, 'page.unpublish', page);

    return reply.send({ success: true, data: { page: await getPage(page.id) } });
  });

  fastify.post('/:id/discard-draft', can('pages.update'), async (request, reply) => {
    const { baseVersion } = versionSchema.parse(request.body ?? {});
    const page = await loadPage(request, 'templates.update');
    const result = await discardDraft(request.user!, page, baseVersion);
    await log(request, 'page.draft_discard', page);

    return reply.send({ success: true, data: result });
  });

  fastify.get('/:id/revisions', can('pages.read'), async (request, reply) => {
    const page = await loadPage(request, 'templates.read');
    const revisions = await db
      .select({
        id: pageRevisions.id,
        kind: pageRevisions.kind,
        title: pageRevisions.title,
        createdAt: pageRevisions.createdAt,
        createdByUsername: users.username,
      })
      .from(pageRevisions)
      .leftJoin(users, eq(pageRevisions.createdBy, users.id))
      .where(eq(pageRevisions.pageId, page.id))
      .orderBy(desc(pageRevisions.createdAt), desc(sql`${pageRevisions}.rowid`));

    return reply.send({ success: true, data: { revisions } });
  });

  fastify.post('/:id/revisions', { ...can('pages.update'), bodyLimit: CONTENT_BODY_LIMIT }, async (request, reply) => {
    const { contentJson } = revisionSchema.parse(request.body);
    const page = await loadPage(request, 'templates.update');
    await storeRevision(request.user!, page, contentJson);
    await log(request, 'page.revision_create', page);

    return reply.status(201).send({ success: true, data: { message: 'Revision stored' } });
  });

  fastify.get('/:id/revisions/:rid', can('pages.read'), async (request, reply) => {
    const page = await loadPage(request, 'templates.read');
    const { rid } = request.params as { rid: string };

    return reply.send({ success: true, data: { revision: await getRevision(page.id, rid) } });
  });

  fastify.post('/:id/revisions/:rid/restore', can('pages.update'), async (request, reply) => {
    const { baseVersion } = versionSchema.parse(request.body ?? {});
    const page = await loadPage(request, 'templates.update');
    const { rid } = request.params as { rid: string };
    const result = await restoreRevision(request.user!, page, rid, baseVersion);
    await log(request, 'page.revision_restore', page, { revisionId: rid });

    return reply.send({ success: true, data: result });
  });

  /** The draft (or a revision) rendered like the public page, for logged-in users only */
  fastify.get('/:id/preview', can('pages.read'), async (request, reply) => {
    const { revision } = previewSchema.parse(request.query);
    const page = await loadPage(request, 'templates.read');
    const contentJson = revision ? (await getRevision(page.id, revision)).contentJson : workingContent(page);
    const isTemplate = page.type === 'template';

    const html = await renderPage({ ...page, contentJson }, await getSettings(), {
      preview: true,
      // A header template must not get the header around it
      withoutLayout: isTemplate,
    });

    return reply
      .header('Cache-Control', 'no-store')
      .header('X-Robots-Tag', 'noindex, nofollow')
      .type('text/html')
      .send(html);
  });
}
