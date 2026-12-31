// PagePress v0.0.37 - 2026-12-30
// Drafts, publishing and revisions of pages, templates and entries, under /pages/:id and /entries/:id

import type { Viewer } from '../lib/render-context.js';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { desc, eq, sql } from 'drizzle-orm';
import type { Permission } from '@pagepress/types';
import { db } from '../lib/db.js';
import { users, type Page } from '../lib/schema.js';
import { requireAuth, requireContent, requirePermission } from '../middleware/auth.js';
import { assertPermissions } from '../lib/permissions.js';
import { audit } from '../lib/activity-log.js';
import { renderElementPage, renderPage } from '../lib/page-renderer.js';
import { getSettings } from '../lib/settings-service.js';
import {
  discardDraft, getPage, getRevision, publishPage, restoreRevision, saveDraft,
  storeRevision, unpublishPage, workingContent, GLOBAL_ELEMENT_STORE, PAGE_STORE,
} from '../lib/page-service.js';
import { ENTRY_STORE, getEntry, unpublishEntry, type LoadedEntry } from '../lib/entries.js';
import { entryRow, entryViewOf, type EntryView } from '../lib/entry-view.js';
import { contentPermission } from '@pagepress/types';
import { CONTENT_BODY_LIMIT } from '../lib/errors.js';

const content = z.record(z.string(), z.unknown());
const version = z.number().int().positive();

const draftSchema = z.object({ contentJson: content, baseVersion: version, keepReplaced: z.boolean().optional() }).strict();
const revisionSchema = z.object({ contentJson: content }).strict();
const versionSchema = z.object({ baseVersion: version.optional() }).strict();
const previewSchema = z.object({
  revision: z.string().optional(),
  /** Whom the conditions of blocks are tested for: the user (default), or a test viewer */
  viewer: z.enum(['self', 'visitor', 'editor', 'admin']).default('self'),
  /** The entry an entry template is shown with */
  example: z.string().max(100).optional(),
}).strict();

export type DocumentKind = 'page' | 'global' | 'entry';

/** What each route needs. Entries need the permissions of their content type, which `loadPage` checks */
const PERMISSIONS = {
  page: { read: 'pages.read', update: 'pages.update', publish: 'pages.publish' },
  global: { read: 'templates.read', update: 'templates.update', publish: 'pages.publish' },
  entry: null,
} as const;

const STORES = { page: PAGE_STORE, global: GLOBAL_ELEMENT_STORE, entry: ENTRY_STORE };

/**
 * Drafts, publishing and revisions, of pages and templates under /pages/:id, and of
 * global elements under /global-elements/:id
 */
export async function pageVersionsRoutes(fastify: FastifyInstance, { kind = 'page' }: { kind?: DocumentKind }): Promise<void> {
  const permissions = PERMISSIONS[kind];
  const can = (action: 'read' | 'update' | 'publish') => ({
    preHandler: [requireAuth, permissions ? requirePermission(permissions[action]) : requireContent(action)],
  });
  const store = STORES[kind];

  /** Load the document of a request. Templates also need the matching template permission */
  async function loadPage(
    request: FastifyRequest, templatePermission: Permission, action?: 'publish',
  ): Promise<Page> {
    const { id } = request.params as { id: string };
    const page = await getPage(id, store);
    if (kind === 'entry') {
      const needed = action ?? (templatePermission === 'templates.read' ? 'read' : 'update');
      assertPermissions(request.user!, contentPermission(page.type, needed) as Permission);
    } else if (page.type === 'template') assertPermissions(request.user!, templatePermission);
    return page;
  }

  async function log(request: FastifyRequest, action: string, page: Page, details?: Record<string, unknown>) {
    const entityType = kind === 'global' ? 'global_element' : kind === 'entry' ? 'entry' : page.type === 'template' ? 'template' : 'page';
    await audit(
      request,
      kind === 'page' ? action : action.replace(/^page\./, kind === 'global' ? 'global_element.' : 'entry.'),
      { type: entityType, id: page.id, name: page.title },
      details,
    );
  }

  fastify.put('/:id/draft', { ...can('update'), bodyLimit: CONTENT_BODY_LIMIT }, async (request, reply) => {
    const body = draftSchema.parse(request.body);
    const page = await loadPage(request, 'templates.update');
    // Autosaves are not logged: the activity log holds what a person decides to do, not every keystroke
    const result = await saveDraft(request.user!, page, body, store);

    return reply.send({ success: true, data: result });
  });

  fastify.post('/:id/publish', can('publish'), async (request, reply) => {
    const { baseVersion } = versionSchema.parse(request.body ?? {});
    const page = await loadPage(request, 'templates.update', 'publish');
    await publishPage(request.user!, page, baseVersion, store, { ip: request.ip });
    // Pages are logged by the action page.published, global elements have no hooks
    if (kind === 'global') await log(request, 'page.publish', page);

    return reply.send({ success: true, data: { page: await getPage(page.id, store) } });
  });

  // A global element is taken offline with the pages that show it, not by itself
  if (kind !== 'global') {
    fastify.post('/:id/unpublish', can('publish'), async (request, reply) => {
      versionSchema.parse(request.body ?? {});
      const page = await loadPage(request, 'templates.update', 'publish');
      const origin = { user: request.user!, ip: request.ip };
      if (kind === 'entry') await unpublishEntry(page as unknown as LoadedEntry, origin);
      else await unpublishPage(page.id, origin);

      return reply.send({ success: true, data: { page: await getPage(page.id, store) } });
    });
  }

  fastify.post('/:id/discard-draft', can('update'), async (request, reply) => {
    const { baseVersion } = versionSchema.parse(request.body ?? {});
    const page = await loadPage(request, 'templates.update');
    const result = await discardDraft(request.user!, page, baseVersion, store);
    await log(request, 'page.draft_discard', page);

    return reply.send({ success: true, data: result });
  });

  fastify.get('/:id/revisions', can('read'), async (request, reply) => {
    const page = await loadPage(request, 'templates.read');
    const table = store.revisions;
    const revisions = await db
      .select({
        id: table.id,
        kind: table.kind,
        title: table.title,
        createdAt: table.createdAt,
        createdByUsername: users.username,
      })
      .from(table)
      .leftJoin(users, eq(table.createdBy, users.id))
      .where(eq(table.pageId, page.id))
      .orderBy(desc(table.createdAt), desc(sql`${table}.rowid`));

    return reply.send({ success: true, data: { revisions } });
  });

  fastify.post('/:id/revisions', { ...can('update'), bodyLimit: CONTENT_BODY_LIMIT }, async (request, reply) => {
    const { contentJson } = revisionSchema.parse(request.body);
    const page = await loadPage(request, 'templates.update');
    await storeRevision(request.user!, page, contentJson, store);
    await log(request, 'page.revision_create', page);

    return reply.status(201).send({ success: true, data: { message: 'Revision stored' } });
  });

  fastify.get('/:id/revisions/:rid', can('read'), async (request, reply) => {
    const page = await loadPage(request, 'templates.read');
    const { rid } = request.params as { rid: string };

    return reply.send({ success: true, data: { revision: await getRevision(page.id, rid, store) } });
  });

  fastify.post('/:id/revisions/:rid/restore', can('update'), async (request, reply) => {
    const { baseVersion } = versionSchema.parse(request.body ?? {});
    const page = await loadPage(request, 'templates.update');
    const { rid } = request.params as { rid: string };
    const result = await restoreRevision(request.user!, page, rid, baseVersion, store);
    await log(request, 'page.revision_restore', page, { revisionId: rid });

    return reply.send({ success: true, data: result });
  });

  /** The draft (or a revision) rendered like the public page, for logged-in users only */
  fastify.get('/:id/preview', can('read'), async (request, reply) => {
    const { revision, viewer, example } = previewSchema.parse(request.query);
    const page = await loadPage(request, 'templates.read');
    const contentJson = revision ? (await getRevision(page.id, revision, store)).contentJson : workingContent(page);
    const isTemplate = page.type === 'template';

    let entry: EntryView | undefined;
    if (kind === 'entry') entry = await entryViewOf(page as unknown as LoadedEntry, { working: true });
    else if (isTemplate && example) {
      const shown = await getEntry(example);
      assertPermissions(request.user!, contentPermission(shown.type, 'read') as Permission);
      entry = await entryViewOf(shown);
    }

    const html = kind === 'global'
      ? await renderElementPage(contentJson, page.title)
      : (await renderPage({ ...page, ...(kind === 'entry' ? entryRow(page as unknown as LoadedEntry) : {}), contentJson }, await getSettings(), {
          entry,
          templateKind: isTemplate ? page.templateType : null,
          preview: true,
          // A header template must not get the header around it
          withoutLayout: isTemplate,
          // The preview shows the conditions as the chosen viewer sees them
          viewer: previewViewer(viewer, request.user ?? null),
        })).html;

    return reply
      .header('Cache-Control', 'no-store')
      .header('X-Robots-Tag', 'noindex, nofollow')
      .type('text/html')
      .send(html);
  });
}

/** The viewer a preview is rendered for. A visitor is nobody; the test roles keep the user's name */
function previewViewer(choice: 'self' | 'visitor' | 'editor' | 'admin', user: Viewer | null): Viewer | null {
  if (choice === 'visitor') return null;
  if (!user) return null;
  return choice === 'self' ? user : { username: user.username, email: user.email, role: choice };
}
