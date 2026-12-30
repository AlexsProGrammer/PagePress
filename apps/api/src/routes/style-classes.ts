// PagePress v0.0.34 - 2026-12-30
// Style classes: reusable styling that elements apply by ID. Read with theme.read, changed with theme.update

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { asc, eq } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { CLASS_NAME_PATTERN, STYLE_CLASS_CATEGORIES, styleBagSchema, type StyleBag } from '@pagepress/types';
import { db } from '../lib/db.js';
import { styleClasses } from '../lib/schema.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { logActivity } from '../lib/activity-log.js';
import { classUsage, findStyleClass, toStyleClass } from '../lib/style-classes.js';

const nameSchema = z.string().regex(CLASS_NAME_PATTERN, 'A class name starts with a letter and uses only letters, digits, "-" and "_"');
const labelSchema = z.string().min(1).max(100);
const categorySchema = z.enum(STYLE_CLASS_CATEGORIES);

const createSchema = z.strictObject({
  name: nameSchema,
  label: labelSchema.optional(),
  category: categorySchema.optional(),
  styling: styleBagSchema.optional(),
});

const updateSchema = z.strictObject({
  name: nameSchema.optional(),
  label: labelSchema.optional(),
  category: categorySchema.optional(),
  styling: styleBagSchema.optional(),
});

const importSchema = z.strictObject({
  classes: z.array(createSchema).min(1).max(200),
});

async function log(request: FastifyRequest, action: string, id: string, name: string) {
  await logActivity({
    userId: request.user!.id,
    username: request.user!.username,
    action: `style_class.${action}`,
    entityType: 'style_class',
    entityId: id,
    entityName: name,
    ipAddress: request.ip,
  });
}

async function assertNameFree(name: string, exceptId?: string): Promise<void> {
  const [existing] = await db.select({ id: styleClasses.id }).from(styleClasses).where(eq(styleClasses.name, name)).limit(1);
  if (existing && existing.id !== exceptId) {
    throw conflict(`A class named "${name}" already exists`);
  }
}

/**
 * Register style class routes
 */
export async function styleClassesRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /style-classes - All classes, by name
   */
  fastify.get('/', { preHandler: [requireAuth, requirePermission('theme.read')] }, async (_request, reply) => {
    const rows = await db.select().from(styleClasses).orderBy(asc(styleClasses.name));
    return reply.send({ success: true, data: { styleClasses: rows.map(toStyleClass) } });
  });

  /**
   * GET /style-classes/:id - One class
   */
  fastify.get('/:id', { preHandler: [requireAuth, requirePermission('theme.read')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const styleClass = await findStyleClass(id);
    if (!styleClass) throw notFound('Class not found');
    return reply.send({ success: true, data: { styleClass } });
  });

  /**
   * GET /style-classes/:id/usage - Where the class is applied, before it is changed or deleted
   */
  fastify.get('/:id/usage', { preHandler: [requireAuth, requirePermission('theme.read')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const styleClass = await findStyleClass(id);
    if (!styleClass) throw notFound('Class not found');
    return reply.send({ success: true, data: { usage: await classUsage(styleClass.id, styleClass.name) } });
  });

  /**
   * POST /style-classes - Create a class
   */
  fastify.post('/', { preHandler: [requireAuth, requirePermission('theme.update')] }, async (request, reply) => {
    const { name, label, category, styling } = createSchema.parse(request.body);
    await assertNameFree(name);

    const id = randomUUID();
    const now = new Date();
    await db.insert(styleClasses).values({
      id,
      name,
      label: label ?? name,
      category: category ?? 'custom',
      styling: (styling ?? {}) as Record<string, unknown>,
      createdBy: request.user!.id,
      createdAt: now,
      updatedAt: now,
    });
    await log(request, 'create', id, name);

    const styleClass = await findStyleClass(id);
    return reply.status(201).send({ success: true, data: { styleClass } });
  });

  /**
   * PUT /style-classes/:id - Change a class. A new name keeps every element that applies it,
   * because elements store the ID
   */
  fastify.put('/:id', { preHandler: [requireAuth, requirePermission('theme.update')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const changes = updateSchema.parse(request.body);

    const existing = await findStyleClass(id);
    if (!existing) throw notFound('Class not found');
    if (changes.name !== undefined) await assertNameFree(changes.name, id);

    const update: Record<string, unknown> = { updatedAt: new Date() };
    if (changes.name !== undefined) update.name = changes.name;
    if (changes.label !== undefined) update.label = changes.label;
    if (changes.category !== undefined) update.category = changes.category;
    if (changes.styling !== undefined) update.styling = changes.styling as StyleBag;

    await db.update(styleClasses).set(update).where(eq(styleClasses.id, id));
    await log(request, 'update', id, changes.name ?? existing.name);

    return reply.send({ success: true, data: { styleClass: await findStyleClass(id) } });
  });

  /**
   * DELETE /style-classes/:id - Delete a class. Elements that still apply it keep the ID; it
   * stops having an effect, and the builder shows the usage before the delete is confirmed
   */
  fastify.delete('/:id', { preHandler: [requireAuth, requirePermission('theme.update')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await findStyleClass(id);
    if (!existing) throw notFound('Class not found');

    await db.delete(styleClasses).where(eq(styleClasses.id, id));
    await log(request, 'delete', id, existing.name);

    return reply.send({ success: true, data: { message: 'Class deleted' } });
  });

  /**
   * POST /style-classes/import - Create classes that were kept in a browser. A name that exists
   * already is skipped and reported, never overwritten
   */
  fastify.post('/import', { preHandler: [requireAuth, requirePermission('theme.update')] }, async (request, reply) => {
    const { classes } = importSchema.parse(request.body);
    if (new Set(classes.map((cls) => cls.name)).size !== classes.length) {
      throw badRequest('The same class name appears more than once');
    }

    const existing = new Set((await db.select({ name: styleClasses.name }).from(styleClasses)).map((row) => row.name));
    const imported: Array<{ id: string; name: string }> = [];
    const skipped: string[] = [];
    const now = new Date();

    for (const cls of classes) {
      if (existing.has(cls.name)) {
        skipped.push(cls.name);
        continue;
      }
      const id = randomUUID();
      await db.insert(styleClasses).values({
        id,
        name: cls.name,
        label: cls.label ?? cls.name,
        category: cls.category ?? 'custom',
        styling: (cls.styling ?? {}) as Record<string, unknown>,
        createdBy: request.user!.id,
        createdAt: now,
        updatedAt: now,
      });
      imported.push({ id, name: cls.name });
      await log(request, 'create', id, cls.name);
    }

    return reply.status(201).send({ success: true, data: { imported, skipped, count: imported.length } });
  });
}
