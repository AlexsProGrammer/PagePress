// PagePress v0.0.37 - 2026-12-30
// Pages CRUD routes — hardened with consistent responses, thrown errors

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { eq, desc, asc, like, and, ne, isNull, isNotNull, sql, count } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { db } from '../lib/db.js';
import { pages, pageRevisions, users } from '../lib/schema.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { generateUniqueSlug, isValidSlug, isSlugUnique } from '../lib/slug.js';
import { CONTENT_BODY_LIMIT, notFound, badRequest, conflict } from '../lib/errors.js';
import { assertPermissions } from '../lib/permissions.js';
import { guardContent } from '../lib/code-guard.js';
import { assertValidTree } from '../lib/content-tree.js';
import { booleanQuery } from '../lib/validation.js';
import { getPage, publishPage, unpublishPage, workingContent } from '../lib/page-service.js';
import {
  assertParent, loadAddressRows, planAddresses, runBatch, type AddressRow,
} from '../lib/page-paths.js';
import { getSettings } from '../lib/settings-service.js';
import { audit } from '../lib/activity-log.js';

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
  type: z.enum(pageTypes).optional(),
  published: booleanQuery.optional(),
  /** Only pages with, or without, unpublished changes */
  changed: booleanQuery.optional(),
  search: z.string().optional(),
  sortBy: z.enum(['title', 'createdAt', 'updatedAt']).optional().default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).optional().default('desc'),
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
    const { page, limit, type, published, changed, search, sortBy, sortOrder } = querySchema.parse(request.query);
    const offset = (page - 1) * limit;

    if (type === 'template') assertPermissions(request.user!, 'templates.read');

    // Build conditions — exclude templates unless type='template' is explicitly requested
    const conditions = [];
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
      .where(eq(pages.id, id))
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
    const { title, slug: requestedSlug, contentJson, published, type, isHomepage, parentId } = createPageSchema.parse(request.body);
    const user = request.user!;
    if (type === 'template') assertPermissions(user, 'templates.create');
    if (published || isHomepage) assertPermissions(user, 'pages.publish');
    if (isHomepage && type !== 'page') throw badRequest(HOMEPAGE_NEEDS_PAGE);
    if (isHomepage && !published) throw badRequest(HOMEPAGE_NEEDS_PUBLISHED);
    if (parentId && type !== 'page') throw badRequest('Only a page can be below another page');

    assertValidTree(contentJson ?? {});
    const content = guardContent(user, null, contentJson ?? {});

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
    const { title, slug: requestedSlug, published, type, isHomepage, parentId } = updatePageSchema.parse(request.body);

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
      if (published) await publishPage(request.user!, await getPage(id));
      else await unpublishPage(id);
    }

    const saved = await getPage(id);
    await audit(request, `${saved.type === 'template' ? 'template' : 'page'}.update`, { type: saved.type === 'template' ? 'template' : 'page', id, name: saved.title }, { published: saved.published });

    return reply.send({ success: true, data: { page: saved } });
  });

  /**
   * DELETE /pages/:id - Delete a page
   */
  fastify.delete('/:id', { preHandler: [requireAuth, requirePermission('pages.delete')] }, async (request, reply) => {
    const { id } = request.params as { id: string };

    const existing = await db
      .select({ id: pages.id, type: pages.type, isHomepage: pages.isHomepage, title: pages.title })
      .from(pages)
      .where(eq(pages.id, id))
      .limit(1);

    if (existing.length === 0) {
      throw notFound('Page not found');
    }

    if (existing[0]!.type === 'template') assertPermissions(request.user!, 'templates.delete');

    if (existing[0]!.isHomepage) {
      throw badRequest('Cannot delete the homepage. Set another page as homepage first.');
    }

    // A sub-page would lose its parent, and with it its address
    const [child] = await db.select({ id: pages.id }).from(pages).where(eq(pages.parentId, id)).limit(1);
    if (child) {
      throw conflict('This page has sub-pages. Move or delete them first');
    }

    const rows = await loadAddressRows();
    const { blogBasePath } = await getSettings();
    const plan = await planAddresses(rows.filter((row) => row.id !== id), blogBasePath);
    await runBatch([db.delete(pages).where(eq(pages.id, id)), ...plan.statements]);

    const area = existing[0]!.type === 'template' ? 'template' : 'page';
    await audit(request, `${area}.delete`, { type: area, id, name: existing[0]!.title });

    return reply.send({ success: true, data: { message: 'Page deleted' } });
  });

  /**
   * POST /pages/:id/duplicate - Duplicate a page
   */
  fastify.post('/:id/duplicate', { preHandler: [requireAuth, requirePermission('pages.create')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const user = request.user!;

    const result = await db.select().from(pages).where(eq(pages.id, id)).limit(1);
    const original = result[0];
    if (!original) {
      throw notFound('Page not found');
    }

    if (original.type === 'template') assertPermissions(user, 'templates.create');

    const originalContent = workingContent(original);
    assertValidTree(originalContent);

    const newTitle = `${original.title} (Copy)`;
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
        contentJson: originalContent,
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

    return reply.status(201).send({
      success: true,
      data: {
        page: {
          id: newId, title: newTitle, slug: newSlug, parentId,
          contentJson: originalContent,
          published: false, isHomepage: false, type: original.type,
          authorId: user.id,
          createdAt: now, updatedAt: now,
        },
      },
    });
  });
}
