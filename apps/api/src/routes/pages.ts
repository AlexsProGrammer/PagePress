// PagePress v0.0.37 - 2026-12-30
// Pages CRUD routes — hardened with consistent responses, thrown errors

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { eq, desc, asc, like, and, ne, isNull, isNotNull, inArray, sql, count } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { db } from '../lib/db.js';
import { pages, pageRevisions, users } from '../lib/schema.js';
import { requireAuth, requirePermission, requireAnyPermission } from '../middleware/auth.js';
import { generateUniqueSlug, isValidSlug, isSlugUnique } from '../lib/slug.js';
import type { BulkResult } from '@pagepress/types';
import { AppError, CONTENT_BODY_LIMIT, notFound, badRequest, conflict } from '../lib/errors.js';
import { assertPermissions } from '../lib/permissions.js';
import { guardContent } from '../lib/code-guard.js';
import { assertValidTree } from '../lib/content-tree.js';
import { booleanQuery } from '../lib/validation.js';
import {
  beforeSavePage, emitPageSaved, getPage, publishPage, unpublishPage, workingContent,
} from '../lib/page-service.js';
import { hooks } from '../lib/hooks.js';
import {
  assertParent, loadAddressRows, planAddresses, runBatch, type AddressRow,
} from '../lib/page-paths.js';
import { trashPages } from '../lib/trash.js';
import { getSettings } from '../lib/settings-service.js';
import { audit } from '../lib/activity-log.js';
import { schedulePage } from '../lib/scheduling.js';
import { WALL_TIME_PATTERN } from '@pagepress/types';

/**
 * Page type enum values - Fixed: unified with frontend types
 */
const pageTypes = ['page', 'post', 'template'] as const;

const HOMEPAGE_NEEDS_PAGE = 'Only a page can be the homepage';
const HOMEPAGE_NEEDS_PUBLISHED = 'Only a published page can be the homepage. Publish the page first';

/**
 * Create page request schema
 */
const createPageSchema = z.strictObject({
  title: z.string().min(1).max(255),
  slug: z.string().min(1).max(255).optional(),
  contentJson: z.record(z.string(), z.unknown()).optional(),
  published: z.boolean().optional().default(false),
  type: z.enum(pageTypes).optional().default('page'),
  isHomepage: z.boolean().optional().default(false),
  /** The page above this one. Only pages can have one */
  parentId: z.string().min(1).max(100).nullable().optional(),
});

/**
 * Update page request schema
 */
const updatePageSchema = z.strictObject({
  title: z.string().min(1).max(255).optional(),
  slug: z.string().min(1).max(255).optional(),
  published: z.boolean().optional(),
  type: z.enum(pageTypes).optional(),
  isHomepage: z.boolean().optional(),
  parentId: z.string().min(1).max(100).nullable().optional(),
});

/**
 * Query parameters schema
 */
const querySchema = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(20),
  /** Everything at once, for the tree view. Paging is ignored */
  tree: booleanQuery.optional(),
  type: z.enum(pageTypes).optional(),
  published: booleanQuery.optional(),
  /** Only pages with, or without, unpublished changes */
  changed: booleanQuery.optional(),
  search: z.string().optional(),
  sortBy: z.enum(['title', 'createdAt', 'updatedAt']).optional().default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).optional().default('desc'),
});

/** The most pages that the tree view shows */
const TREE_LIMIT = 1000;

const bulkSchema = z.strictObject({
  action: z.enum(['publish', 'unpublish', 'author', 'delete']),
  ids: z.array(z.string().min(1).max(100)).min(1).max(100),
  authorId: z.string().min(1).max(100).optional(),
});

/**
 * Register pages routes
 */
export async function pagesRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /pages - List all pages with pagination and filtering. The list has no page content:
   * the builder loads that for one page
   */
  fastify.get('/', { preHandler: [requireAuth, requirePermission('pages.read')] }, async (request, reply) => {
    const query = querySchema.parse(request.query);
    const { type, published, changed, search, sortBy, sortOrder, tree } = query;
    const page = tree ? 1 : query.page;
    const limit = tree ? TREE_LIMIT : query.limit;
    const offset = (page - 1) * limit;

    if (type === 'template') assertPermissions(request.user!, 'templates.read');

    // Build conditions — exclude templates unless type='template' is explicitly requested
    const conditions = [isNull(pages.deletedAt)];
    if (type) {
      conditions.push(eq(pages.type, type));
    } else {
      // By default, exclude templates from pages listing
      conditions.push(ne(pages.type, 'template'));
    }
    if (published !== undefined) conditions.push(eq(pages.published, published));
    if (changed !== undefined) conditions.push(changed ? isNotNull(pages.draftJson) : isNull(pages.draftJson));
    if (search) conditions.push(like(pages.title, `%${search}%`));

    const whereClause = and(...conditions);

    const total = (await db.select({ total: count() }).from(pages).where(whereClause))[0]?.total ?? 0;

    const sortColumn = sortBy === 'title' ? pages.title : sortBy === 'updatedAt' ? pages.updatedAt : pages.createdAt;
    const sortFn = sortOrder === 'asc' ? asc : desc;

    const result = await db
      .select({
        id: pages.id,
        title: pages.title,
        slug: pages.slug,
        path: pages.path,
        parentId: pages.parentId,
        published: pages.published,
        scheduledAt: pages.scheduledAt,
        hasDraft: sql<boolean>`${pages.draftJson} IS NOT NULL`.mapWith(Boolean),
        isHomepage: pages.isHomepage,
        type: pages.type,
        templateType: pages.templateType,
        headerTemplateId: pages.headerTemplateId,
        footerTemplateId: pages.footerTemplateId,
        authorId: pages.authorId,
        authorUsername: users.username,
        createdAt: pages.createdAt,
        updatedAt: pages.updatedAt,
      })
      .from(pages)
      .leftJoin(users, eq(pages.authorId, users.id))
      .where(whereClause)
      .orderBy(sortFn(sortColumn))
      .limit(limit)
      .offset(offset);

    return reply.send({
      success: true,
      data: {
        pages: result,
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      },
    });
  });

  /**
   * GET /pages/:id - Get single page by ID
   */
  fastify.get('/:id', { preHandler: [requireAuth, requirePermission('pages.read')] }, async (request, reply) => {
    const { id } = request.params as { id: string };

    const result = await db
      .select({
        id: pages.id,
        title: pages.title,
        slug: pages.slug,
        path: pages.path,
        parentId: pages.parentId,
        contentJson: pages.contentJson,
        draftJson: pages.draftJson,
        version: pages.version,
        publishedAt: pages.publishedAt,
        scheduledAt: pages.scheduledAt,
        published: pages.published,
        isHomepage: pages.isHomepage,
        type: pages.type,
        templateType: pages.templateType,
        headerTemplateId: pages.headerTemplateId,
        footerTemplateId: pages.footerTemplateId,
        authorId: pages.authorId,
        authorUsername: users.username,
        createdAt: pages.createdAt,
        updatedAt: pages.updatedAt,
      })
      .from(pages)
      .leftJoin(users, eq(pages.authorId, users.id))
      .where(and(eq(pages.id, id), isNull(pages.deletedAt)))
      .limit(1);

    const page = result[0];
    if (!page) {
      throw notFound('Page not found');
    }
    if (page.type === 'template') assertPermissions(request.user!, 'templates.read');

    return reply.send({ success: true, data: { page } });
  });

  /**
   * POST /pages - Create a new page
   */
  fastify.post('/', { preHandler: [requireAuth, requirePermission('pages.create')], bodyLimit: CONTENT_BODY_LIMIT }, async (request, reply) => {
    const body = createPageSchema.parse(request.body);
    const { slug: requestedSlug, contentJson, published, type, isHomepage, parentId } = body;
    let { title } = body;
    const user = request.user!;
    if (type === 'template') assertPermissions(user, 'templates.create');
    if (published || isHomepage) assertPermissions(user, 'pages.publish');
    if (isHomepage && type !== 'page') throw badRequest(HOMEPAGE_NEEDS_PAGE);
    if (isHomepage && !published) throw badRequest(HOMEPAGE_NEEDS_PUBLISHED);
    if (parentId && type !== 'page') throw badRequest('Only a page can be below another page');

    assertValidTree(contentJson ?? {});
    let content = guardContent(user, null, contentJson ?? {});
    ({ title, contentJson: content } = await beforeSavePage(
      { title, contentJson: content }, { pageId: null, type, user, reason: 'create' },
    ));

    // Generate or validate slug
    let slug: string;
    if (requestedSlug) {
      if (!isValidSlug(requestedSlug)) {
        throw badRequest('Invalid slug format. Use lowercase letters, numbers, and hyphens only.');
      }
      const isUnique = await isSlugUnique(requestedSlug);
      if (!isUnique) {
        throw conflict('Slug already in use');
      }
      slug = requestedSlug;
    } else {
      slug = await generateUniqueSlug(title);
    }

    const pageId = randomUUID();
    const now = new Date();
    const parent = parentId ?? null;

    const rows = await loadAddressRows();
    assertParent(rows, pageId, parent);
    const { blogBasePath } = await getSettings();
    const newRow: AddressRow = { id: pageId, slug, parentId: parent, type, published, path: null };
    const plan = await planAddresses([...rows, newRow], blogBasePath);

    const insert = db.insert(pages).values({
      id: pageId,
      title,
      slug,
      parentId: parent,
      contentJson: content,
      published,
      isHomepage,
      type,
      publishedAt: published ? now : null,
      authorId: user.id,
      createdAt: now,
      updatedAt: now,
    });
    // One batch, so that a failed insert does not leave the site without a homepage
    if (isHomepage) {
      await runBatch([
        db.update(pages).set({ isHomepage: false, updatedAt: now }).where(eq(pages.isHomepage, true)),
        insert,
        ...plan.statements,
      ]);
    } else {
      await runBatch([insert, ...plan.statements]);
    }
    if (published) {
      await db.insert(pageRevisions).values({
        id: randomUUID(), pageId, contentJson: content, title, kind: 'publish', createdBy: user.id, createdAt: now,
      });
    }

    await audit(request, `${type === 'template' ? 'template' : 'page'}.create`, { type: type === 'template' ? 'template' : 'page', id: pageId, name: title }, { pageType: type });
    await emitPageSaved(pageId, user, 'create');
    if (published) await hooks.actions.emit('page.published', { page: await getPage(pageId), user, ip: request.ip });

    return reply.status(201).send({
      success: true,
      data: {
        page: {
          id: pageId, title, slug, path: plan.changes.find((change) => change.id === pageId)?.to ?? null,
          parentId: parent,
          contentJson: content,
          published, isHomepage, type,
          authorId: user.id,
          createdAt: now, updatedAt: now,
        },
      },
    });
  });

  /**
   * PUT /pages/:id - Update a page
   */
  fastify.put('/:id', { preHandler: [requireAuth, requirePermission('pages.update')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = updatePageSchema.parse(request.body);
    const { slug: requestedSlug, published, type, isHomepage, parentId } = body;
    let { title } = body;

    // Check if page exists
    const current = await getPage(id);
    if (current.type === 'template' || type === 'template') {
      assertPermissions(request.user!, 'templates.update');
    }
    // Sending the value a page already has is not publishing
    const publishedChanges = published !== undefined && published !== current.published;
    if (publishedChanges || (isHomepage !== undefined && isHomepage !== current.isHomepage)) {
      assertPermissions(request.user!, 'pages.publish');
    }

    // Validate slug if provided
    if (requestedSlug) {
      if (!isValidSlug(requestedSlug)) {
        throw badRequest('Invalid slug format. Use lowercase letters, numbers, and hyphens only.');
      }
      const isUnique = await isSlugUnique(requestedSlug, id);
      if (!isUnique) {
        throw conflict('Slug already in use');
      }
    }

    // The state the page will have. Publishing happens below, but the address depends on it already
    const nextType = type ?? current.type;
    const nextPublished = published ?? current.published;
    const nextIsHomepage = isHomepage ?? current.isHomepage;
    if (nextIsHomepage && nextType !== 'page') throw badRequest(HOMEPAGE_NEEDS_PAGE);
    if (nextIsHomepage && !nextPublished) {
      throw badRequest(published === false
        ? 'The homepage must stay published. Make another page the homepage first'
        : HOMEPAGE_NEEDS_PUBLISHED);
    }
    if (parentId && nextType !== 'page') throw badRequest('Only a page can be below another page');

    const rows = await loadAddressRows();
    if (nextType !== 'page' && rows.some((row) => row.parentId === id)) {
      throw badRequest('Move the sub-pages of this page first');
    }
    const nextParent = nextType === 'page' ? (parentId !== undefined ? parentId : current.parentId) : null;
    assertParent(rows, id, nextParent);

    // The content does not change here: a guard can rename the page or stop the change
    const guarded = await beforeSavePage(
      { title: title ?? current.title, contentJson: workingContent(current) },
      { pageId: id, type: nextType, user: request.user!, reason: 'update' },
    );
    if (guarded.title !== (title ?? current.title)) title = guarded.title;

    // Build update object
    const updateData: Record<string, unknown> = { updatedAt: new Date() };
    if (title !== undefined) updateData.title = title;
    if (requestedSlug !== undefined) updateData.slug = requestedSlug;
    if (type !== undefined) updateData.type = type;
    if (isHomepage !== undefined) updateData.isHomepage = isHomepage;
    if (nextParent !== current.parentId) updateData.parentId = nextParent;

    const { blogBasePath } = await getSettings();
    const after = rows.map((row) => (row.id === id
      ? { ...row, slug: requestedSlug ?? row.slug, parentId: nextParent, type: nextType, published: nextPublished }
      : row));
    const plan = await planAddresses(after, blogBasePath);

    const statements = [];
    if (isHomepage === true) {
      statements.push(db.update(pages).set({ isHomepage: false, updatedAt: new Date() }).where(eq(pages.isHomepage, true)));
    }
    statements.push(db.update(pages).set(updateData).where(eq(pages.id, id)), ...plan.statements);
    await runBatch(statements);

    // Going live takes the draft with it
    if (publishedChanges) {
      if (published) await publishPage(request.user!, await getPage(id), undefined, undefined, { ip: request.ip });
      else await unpublishPage(id, { user: request.user!, ip: request.ip });
    }

    const saved = await getPage(id);
    await audit(request, `${saved.type === 'template' ? 'template' : 'page'}.update`, { type: saved.type === 'template' ? 'template' : 'page', id, name: saved.title }, { published: saved.published });
    await emitPageSaved(id, request.user!, 'update');

    return reply.send({ success: true, data: { page: saved } });
  });

  /**
   * PUT /pages/:id/schedule - Publish later. `at` is the time on a clock in the time zone of the site,
   * null cancels
   */
  fastify.put('/:id/schedule', { preHandler: [requireAuth, requirePermission('pages.publish')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const { at } = z.strictObject({ at: z.string().regex(WALL_TIME_PATTERN, 'Enter a date and a time').nullable() }).parse(request.body);
    const page = await getPage(id);
    if (page.type === 'template') throw badRequest('Templates cannot be scheduled');

    const scheduledAt = await schedulePage(id, request.user!.id, at);
    await audit(request, at ? 'page.schedule' : 'page.unschedule', { type: 'page', id, name: page.title }, at ? { at: scheduledAt!.toISOString() } : undefined);
    return reply.send({ success: true, data: { scheduledAt } });
  });

  /**
   * DELETE /pages/:id - Move a page to the trash
   */
  fastify.delete('/:id', { preHandler: [requireAuth, requirePermission('pages.delete')] }, async (request, reply) => {
    const { id } = request.params as { id: string };

    const existing = await getPage(id);
    if (existing.type === 'template') assertPermissions(request.user!, 'templates.delete');

    const { failed } = await trashPages([id], { user: request.user!, ip: request.ip });
    if (failed[0]) throw failed[0].error;

    return reply.send({ success: true, data: { message: 'Page moved to the trash' } });
  });

  /**
   * POST /pages/bulk - One action on several pages or posts. Each one that cannot be done is named
   * with its reason, and the others are done
   */
  fastify.post('/bulk', { preHandler: [requireAuth, requireAnyPermission('pages.update', 'pages.delete')] }, async (request, reply) => {
    const { action, ids, authorId } = bulkSchema.parse(request.body);
    const user = request.user!;
    if (action === 'delete') assertPermissions(user, 'pages.delete');
    else if (action === 'author') assertPermissions(user, 'pages.update', 'users.read');
    else assertPermissions(user, 'pages.update', 'pages.publish');

    const rows = await db
      .select({ id: pages.id, title: pages.title })
      .from(pages)
      .where(and(inArray(pages.id, ids), ne(pages.type, 'template'), isNull(pages.deletedAt)));
    const titles = new Map(rows.map((row) => [row.id, row.title]));
    const failed: BulkResult['failed'] = ids
      .filter((id) => !titles.has(id))
      .map((id) => ({ id, title: id, message: 'Page not found' }));
    const found = [...titles.keys()];
    let done: string[] = [];

    if (action === 'delete') {
      const result = await trashPages(found, { user, ip: request.ip, bulk: true });
      done = result.done.map((row) => row.id);
      failed.push(...result.failed.map(({ id, title, error }) => ({ id, title, message: error.message })));
    } else if (action === 'author') {
      if (!authorId) throw badRequest('Choose the new author');
      const [author] = await db.select({ id: users.id }).from(users).where(eq(users.id, authorId)).limit(1);
      if (!author) throw badRequest('The new author does not exist');
      if (found.length > 0) {
        await db.update(pages).set({ authorId, updatedAt: new Date() }).where(inArray(pages.id, found));
      }
      done = found;
    } else {
      for (const id of found) {
        try {
          if (action === 'publish') {
            await publishPage(user, await getPage(id), undefined, undefined, { ip: request.ip, bulk: true });
          } else {
            if ((await getPage(id)).isHomepage) throw badRequest('The homepage must stay published');
            await unpublishPage(id, { user, ip: request.ip, bulk: true });
          }
          done.push(id);
        } catch (error) {
          if (!(error instanceof AppError)) throw error;
          failed.push({ id, title: titles.get(id)!, message: error.message });
        }
      }
    }

    // The other actions are logged by their hooks
    if (action === 'author') {
      for (const id of done) {
        await audit(request, 'page.update', { type: 'page', id, name: titles.get(id)! }, { bulk: true, authorId });
      }
    }

    const data: BulkResult = { done, failed };
    return reply.send({ success: true, data });
  });

  /**
   * POST /pages/:id/duplicate - Duplicate a page
   */
  fastify.post('/:id/duplicate', { preHandler: [requireAuth, requirePermission('pages.create')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const user = request.user!;

    const result = await db.select().from(pages).where(and(eq(pages.id, id), isNull(pages.deletedAt))).limit(1);
    const original = result[0];
    if (!original) {
      throw notFound('Page not found');
    }

    if (original.type === 'template') assertPermissions(user, 'templates.create');

    const originalContent = workingContent(original);
    assertValidTree(originalContent);

    const { title: newTitle, contentJson: copiedContent } = await beforeSavePage(
      { title: `${original.title} (Copy)`, contentJson: originalContent },
      { pageId: null, type: original.type, user, reason: 'duplicate' },
    );
    const newSlug = await generateUniqueSlug(newTitle);
    const newId = randomUUID();
    const now = new Date();
    // The copy sits next to the original, under the same parent
    const parentId = original.type === 'page' ? original.parentId : null;

    const rows = await loadAddressRows();
    const { blogBasePath } = await getSettings();
    const plan = await planAddresses(
      [...rows, { id: newId, slug: newSlug, parentId, type: original.type, published: false, path: null }],
      blogBasePath,
    );

    await runBatch([
      db.insert(pages).values({
        id: newId,
        title: newTitle,
        slug: newSlug,
        parentId,
        contentJson: copiedContent,
        published: false,
        isHomepage: false,
        type: original.type,
        authorId: user.id,
        createdAt: now,
        updatedAt: now,
      }),
      ...plan.statements,
    ]);

    const area = original.type === 'template' ? 'template' : 'page';
    await audit(request, `${area}.duplicate`, { type: area, id: newId, name: newTitle }, { from: id });
    await emitPageSaved(newId, user, 'duplicate');

    return reply.status(201).send({
      success: true,
      data: {
        page: {
          id: newId, title: newTitle, slug: newSlug, parentId,
          contentJson: copiedContent,
          published: false, isHomepage: false, type: original.type,
          authorId: user.id,
          createdAt: now, updatedAt: now,
        },
      },
    });
  });
}
