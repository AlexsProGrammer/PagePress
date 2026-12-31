// PagePress v0.0.37 - 2026-12-30
// Section Templates CRUD routes — reusable saved element/group templates

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { eq, desc, asc, like, and, isNull, type SQL } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { db } from '../lib/db.js';
import { sectionTemplates } from '../lib/schema.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { notFound, badRequest, CONTENT_BODY_LIMIT } from '../lib/errors.js';
import { guardContent } from '../lib/code-guard.js';
import { isIncompleteElement, wrapInDocument, isElementTree, type TreeNode } from '@pagepress/types';
import { assertElementTree } from '../lib/content-tree.js';
import { audit } from '../lib/activity-log.js';
import { renderElementPage } from '../lib/page-renderer.js';

/**
 * Section template categories
 */
const categories = [
  'hero', 'features', 'cta', 'contact', 'testimonials',
  'pricing', 'faq', 'footer', 'header', 'content', 'gallery', 'other',
] as const;

/**
 * Create section template request schema
 */
const createSectionTemplateSchema = z.strictObject({
  name: z.string().min(1).max(255),
  description: z.string().max(1000).nullable().optional(),
  category: z.enum(categories).optional().default('other'),
  contentJson: z.record(z.string(), z.unknown()),
  thumbnail: z.string().max(2000).optional(),
});

/**
 * Update section template request schema
 */
const updateSectionTemplateSchema = z.strictObject({
  name: z.string().min(1).max(255).optional(),
  description: z.string().max(1000).nullable().optional(),
  category: z.enum(categories).optional(),
  contentJson: z.record(z.string(), z.unknown()).optional(),
  thumbnail: z.string().max(2000).nullable().optional(),
});

/**
 * Query parameters schema
 */
const querySchema = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(50),
  category: z.enum(categories).optional(),
  search: z.string().optional(),
  sortBy: z.enum(['name', 'createdAt', 'updatedAt', 'category']).optional().default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).optional().default('desc'),
});

/**
 * Import schema - array of section templates
 */
const importSchema = z.strictObject({
  templates: z.array(z.strictObject({
    name: z.string().min(1).max(255),
    description: z.string().max(1000).nullable().optional(),
    category: z.enum(categories).optional().default('other'),
    contentJson: z.record(z.string(), z.unknown()),
    thumbnail: z.string().max(2000).optional(),
  })),
});

/** Templates that are not in the trash */
const live = isNull(sectionTemplates.deletedAt);

/** Saved by an earlier version without the elements inside it */
function withFlag<T extends { contentJson: unknown }>(template: T): T & { incomplete: boolean } {
  return { ...template, incomplete: isIncompleteElement(template.contentJson) };
}

async function log(request: FastifyRequest, action: string, id: string, name: string) {
  await audit(request, `section_template.${action}`, { type: 'section_template', id: id, name: name });
}

/**
 * Register section templates routes
 */
export async function sectionTemplatesRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /section-templates - List all section templates
   */
  fastify.get('/', { preHandler: [requireAuth, requirePermission('templates.read')] }, async (request, reply) => {
    const { page, limit, category, search, sortBy, sortOrder } = querySchema.parse(request.query);
    const offset = (page - 1) * limit;

    const conditions: SQL[] = [live];
    if (category) conditions.push(eq(sectionTemplates.category, category));
    if (search) conditions.push(like(sectionTemplates.name, `%${search}%`));

    const whereClause = and(...conditions);

    // Get total count
    const countResult = await db
      .select({ id: sectionTemplates.id })
      .from(sectionTemplates)
      .where(whereClause);
    const total = countResult.length;

    // Get templates
    const sortColumn = sortBy === 'name'
      ? sectionTemplates.name
      : sortBy === 'category'
        ? sectionTemplates.category
        : sortBy === 'updatedAt'
          ? sectionTemplates.updatedAt
          : sectionTemplates.createdAt;
    const sortFn = sortOrder === 'asc' ? asc : desc;

    const result = await db
      .select()
      .from(sectionTemplates)
      .where(whereClause)
      .orderBy(sortFn(sortColumn))
      .limit(limit)
      .offset(offset);

    return reply.send({
      success: true,
      data: {
        sectionTemplates: result.map(withFlag),
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      },
    });
  });

  /**
   * GET /section-templates/categories - Get list of categories with counts
   */
  fastify.get('/categories', { preHandler: [requireAuth, requirePermission('templates.read')] }, async (_request, reply) => {
    const result = await db
      .select({
        category: sectionTemplates.category,
        id: sectionTemplates.id,
      })
      .from(sectionTemplates)
      .where(live);

    const categoryCounts: Record<string, number> = {};
    for (const row of result) {
      categoryCounts[row.category] = (categoryCounts[row.category] || 0) + 1;
    }

    return reply.send({
      success: true,
      data: { categories: categoryCounts },
    });
  });

  /**
   * GET /section-templates/:id - Get single section template
   */
  fastify.get('/:id', { preHandler: [requireAuth, requirePermission('templates.read')] }, async (request, reply) => {
    const { id } = request.params as { id: string };

    const result = await db
      .select()
      .from(sectionTemplates)
      .where(and(eq(sectionTemplates.id, id), live))
      .limit(1);

    if (result.length === 0) {
      throw notFound('Section template not found');
    }

    return reply.send({ success: true, data: { sectionTemplate: withFlag(result[0]!) } });
  });

  /**
   * GET /section-templates/:id/preview - The template as a page would show it
   */
  fastify.get('/:id/preview', { preHandler: [requireAuth, requirePermission('templates.read')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const [template] = await db.select().from(sectionTemplates).where(and(eq(sectionTemplates.id, id), live)).limit(1);
    if (!template) throw notFound('Section template not found');

    const content = template.contentJson;
    // Of an incomplete one there is only the element itself
    const tree = isElementTree(content)
      ? content
      : { rootId: 'element', nodes: { element: { ...(content as unknown as TreeNode), nodes: [], linkedNodes: {} } } };

    return reply
      .header('Cache-Control', 'no-store')
      .header('X-Robots-Tag', 'noindex, nofollow')
      .type('text/html')
      .send(await renderElementPage(wrapInDocument(tree), template.name));
  });

  /**
   * POST /section-templates - Create a section template
   */
  fastify.post('/', { preHandler: [requireAuth, requirePermission('templates.create')], bodyLimit: CONTENT_BODY_LIMIT }, async (request, reply) => {
    const { name, description, category, contentJson, thumbnail } = createSectionTemplateSchema.parse(request.body);
    const user = request.user!;

    assertElementTree(contentJson);
    const content = guardContent(user, null, contentJson);
    const templateId = randomUUID();
    const now = new Date();

    await db.insert(sectionTemplates).values({
      id: templateId,
      name,
      description: description ?? null,
      category,
      contentJson: content,
      thumbnail: thumbnail ?? null,
      createdBy: user.id,
      createdAt: now,
      updatedAt: now,
    });
    await log(request, 'create', templateId, name);

    return reply.status(201).send({
      success: true,
      data: {
        sectionTemplate: {
          id: templateId, name,
          description: description ?? null,
          category, contentJson: content,
          thumbnail: thumbnail ?? null,
          createdBy: user.id,
          createdAt: now, updatedAt: now,
        },
      },
    });
  });

  /**
   * PUT /section-templates/:id - Update a section template
   */
  fastify.put('/:id', { preHandler: [requireAuth, requirePermission('templates.update')], bodyLimit: CONTENT_BODY_LIMIT }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const { name, description, category, contentJson, thumbnail } = updateSectionTemplateSchema.parse(request.body);

    const existing = await db
      .select({ id: sectionTemplates.id, name: sectionTemplates.name, contentJson: sectionTemplates.contentJson })
      .from(sectionTemplates)
      .where(and(eq(sectionTemplates.id, id), live))
      .limit(1);

    if (existing.length === 0) {
      throw notFound('Section template not found');
    }

    if (contentJson) assertElementTree(contentJson);
    const content = contentJson && guardContent(request.user!, existing[0]!.contentJson, contentJson);

    const updateData: Record<string, unknown> = { updatedAt: new Date() };
    if (name !== undefined) updateData.name = name;
    if (description !== undefined) updateData.description = description;
    if (category !== undefined) updateData.category = category;
    if (content !== undefined) updateData.contentJson = content;
    if (thumbnail !== undefined) updateData.thumbnail = thumbnail;

    await db.update(sectionTemplates).set(updateData).where(eq(sectionTemplates.id, id));

    const result = await db.select().from(sectionTemplates).where(eq(sectionTemplates.id, id)).limit(1);
    await log(request, 'update', id, result[0]!.name);

    return reply.send({ success: true, data: { sectionTemplate: withFlag(result[0]!) } });
  });

  /**
   * DELETE /section-templates/:id - Move a section template to the trash
   */
  fastify.delete('/:id', { preHandler: [requireAuth, requirePermission('templates.delete')] }, async (request, reply) => {
    const { id } = request.params as { id: string };

    const existing = await db
      .select({ id: sectionTemplates.id, name: sectionTemplates.name })
      .from(sectionTemplates)
      .where(and(eq(sectionTemplates.id, id), live))
      .limit(1);

    if (existing.length === 0) {
      throw notFound('Section template not found');
    }

    await db.update(sectionTemplates).set({ deletedAt: new Date() }).where(eq(sectionTemplates.id, id));
    await log(request, 'delete', id, existing[0]!.name);

    return reply.send({ success: true, data: { message: 'Section template moved to the trash' } });
  });

  /**
   * POST /section-templates/import - Import section templates from JSON
   */
  fastify.post('/import', { preHandler: [requireAuth, requirePermission('templates.create')], bodyLimit: CONTENT_BODY_LIMIT }, async (request, reply) => {
    const { templates } = importSchema.parse(request.body);
    const user = request.user!;

    if (templates.length === 0) {
      throw badRequest('No templates to import');
    }

    if (templates.length > 50) {
      throw badRequest('Cannot import more than 50 templates at once');
    }

    const now = new Date();
    const imported: Array<{ id: string; name: string }> = [];

    // Check all of them first, so a refused import stores nothing
    templates.forEach((tmpl) => assertElementTree(tmpl.contentJson, { allowSingleNode: true }));
    const checked = templates.map((tmpl) => ({
      ...tmpl,
      contentJson: guardContent(user, null, tmpl.contentJson),
    }));

    for (const tmpl of checked) {
      const templateId = randomUUID();
      await db.insert(sectionTemplates).values({
        id: templateId,
        name: tmpl.name,
        description: tmpl.description ?? null,
        category: tmpl.category,
        contentJson: tmpl.contentJson,
        thumbnail: tmpl.thumbnail ?? null,
        createdBy: user.id,
        createdAt: now,
        updatedAt: now,
      });
      imported.push({ id: templateId, name: tmpl.name });
      await log(request, 'create', templateId, tmpl.name);
    }

    return reply.status(201).send({
      success: true,
      data: { imported, count: imported.length },
    });
  });

  /**
   * POST /section-templates/export - Export section templates as JSON
   */
  fastify.post('/export', { preHandler: [requireAuth, requirePermission('templates.read')] }, async (request, reply) => {
    const exportSchema = z.strictObject({
      ids: z.array(z.string()).optional(),
      category: z.enum(categories).optional(),
    });

    const { ids, category } = exportSchema.parse(request.body);

    let result;
    if (ids && ids.length > 0) {
      // Export specific templates
      const templates = [];
      for (const id of ids) {
        const tmpl = await db.select().from(sectionTemplates).where(and(eq(sectionTemplates.id, id), live)).limit(1);
        if (tmpl.length > 0) templates.push(tmpl[0]);
      }
      result = templates;
    } else if (category) {
      result = await db.select().from(sectionTemplates).where(and(eq(sectionTemplates.category, category), live));
    } else {
      result = await db.select().from(sectionTemplates).where(live);
    }

    // Strip internal fields for export
    const exportData = result.map(t => ({
      name: t!.name,
      description: t!.description,
      category: t!.category,
      contentJson: t!.contentJson,
      thumbnail: t!.thumbnail,
    }));

    return reply.send({
      success: true,
      data: { templates: exportData, count: exportData.length },
    });
  });
}
