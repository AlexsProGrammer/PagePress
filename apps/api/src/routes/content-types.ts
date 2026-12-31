// Content types, and the categories and tags that entries can have. Changing them needs types.manage

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { and, asc, eq } from 'drizzle-orm';
import {
  contentPermission, contentTypeInputSchema, contentTypeSettingsSchema, fieldsSchema, type Permission, type Taxonomy,
} from '@pagepress/types';
import { db } from '../lib/db.js';
import { taxonomies, terms } from '../lib/schema.js';
import { requireAuth, requireContent, requirePermission } from '../middleware/auth.js';
import { audit } from '../lib/activity-log.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { cleanType, createType, deleteType, getType, listTypes, previewChange, updateType } from '../lib/content-types.js';
import { generateSlug } from '../lib/slug.js';

const updateSchema = z.strictObject({
  name: z.string().min(1).max(100).optional(),
  icon: z.string().max(60).optional(),
  fields: fieldsSchema.optional(),
  settings: contentTypeSettingsSchema.optional(),
  /** Needed when fields are removed */
  confirmRemove: z.boolean().optional(),
});

const nameSchema = z.strictObject({ name: z.string().min(1).max(100) });
const termSchema = z.strictObject({ name: z.string().min(1).max(100), parentId: z.string().max(100).nullable().optional() });

const renameSchema = z.strictObject({ name: z.string().min(1).max(100) });

const slugOf = (request: FastifyRequest) => z.object({ slug: z.string().max(40) }).parse(request.params).slug;
const idOf = (request: FastifyRequest) => z.object({ id: z.string().max(100) }).parse(request.params).id;

/** Who may see a type: who may read its entries, and who manages types */
function maySee(request: FastifyRequest, slug: string): boolean {
  const { permissions } = request.user!;
  return permissions.includes('types.manage') || permissions.includes(contentPermission(slug, 'read') as Permission);
}

export async function contentTypesRoutes(fastify: FastifyInstance): Promise<void> {
  const read = { preHandler: [requireAuth] };
  const manage = { preHandler: [requireAuth, requirePermission('types.manage')] };

  fastify.get('/', read, async (request, reply) => {
    const types = (await listTypes()).filter((type) => maySee(request, type.slug));
    return reply.send({ success: true, data: { types } });
  });

  fastify.get('/:slug', read, async (request, reply) => {
    const slug = slugOf(request);
    if (!maySee(request, slug)) throw forbidden(`Missing permission: ${contentPermission(slug, 'read')}`);
    return reply.send({ success: true, data: { type: await getType(slug) } });
  });

  fastify.post('/', manage, async (request, reply) => {
    const input = contentTypeInputSchema.parse(request.body);
    if (input.fields.some((field) => field.locked)) throw badRequest('Only plugins can lock fields');
    const type = await createType(input);
    await audit(request, 'content_type.create', { type: 'content_type', id: type.id, name: type.name });
    return reply.status(201).send({ success: true, data: { type } });
  });

  /** A definition that was exported. The same as creating a type */
  fastify.post('/import', manage, async (request, reply) => {
    const input = contentTypeInputSchema.parse(request.body);
    const type = await createType({ ...input, fields: input.fields.map(({ locked: _locked, ...field }) => field) });
    await audit(request, 'content_type.import', { type: 'content_type', id: type.id, name: type.name });
    return reply.status(201).send({ success: true, data: { type } });
  });

  fastify.get('/:slug/export', manage, async (request, reply) => {
    const { slug, name, icon, fields, settings } = await getType(slugOf(request));
    return reply
      .header('Content-Disposition', `attachment; filename="${slug}.content-type.json"`)
      .send({ success: true, data: { definition: { slug, name, icon, fields, settings } } });
  });

  fastify.put('/:slug', manage, async (request, reply) => {
    const { confirmRemove, ...update } = updateSchema.parse(request.body);
    const type = await updateType(slugOf(request), update, { confirmRemove });
    await audit(request, 'content_type.update', { type: 'content_type', id: type.id, name: type.name }, { keys: Object.keys(update) });
    return reply.send({ success: true, data: { type } });
  });

  /** What new fields would do to the stored entries. Changes nothing */
  fastify.post('/:slug/preview', manage, async (request, reply) => {
    const { fields } = z.strictObject({ fields: fieldsSchema }).parse(request.body);
    const preview = await previewChange(await getType(slugOf(request)), fields);
    await audit(request, 'content_type.preview', { type: 'content_type', name: slugOf(request) });
    return reply.send({ success: true, data: { preview } });
  });

  /** Delete the data of removed fields for good */
  fastify.post('/:slug/clean', manage, async (request, reply) => {
    const changed = await cleanType(slugOf(request));
    await audit(request, 'content_type.clean', { type: 'content_type', name: slugOf(request) }, { changed });
    return reply.send({ success: true, data: { changed } });
  });

  fastify.delete('/:slug', manage, async (request, reply) => {
    const slug = slugOf(request);
    await deleteType(slug);
    await audit(request, 'content_type.delete', { type: 'content_type', name: slug });
    return reply.send({ success: true, data: { message: 'Deleted' } });
  });

  // ─── Categories and tags ─────────────────────────────────────────────

  fastify.get('/taxonomies', { preHandler: [requireAuth, requireContent('read', 'types.manage')] }, async (_request, reply) => {
    const all = await db.select().from(terms).orderBy(asc(terms.name));
    const list: Taxonomy[] = (await db.select().from(taxonomies).orderBy(asc(taxonomies.name))).map(({ id, slug, name }) => ({
      id, slug, name,
      terms: all.filter((term) => term.taxonomyId === id)
        .map(({ id, name, slug, parentId, locale }) => ({ id, name, slug, parentId, locale })),
    }));
    return reply.send({ success: true, data: { taxonomies: list } });
  });

  fastify.post('/taxonomies', manage, async (request, reply) => {
    const { name } = nameSchema.parse(request.body);
    const slug = generateSlug(name);
    if (!slug) throw badRequest('Use letters or numbers in the name');
    const [taken] = await db.select({ id: taxonomies.id }).from(taxonomies).where(eq(taxonomies.slug, slug));
    if (taken) throw conflict('There is already one with this name');
    const id = randomUUID();
    await db.insert(taxonomies).values({ id, slug, name });
    await audit(request, 'taxonomy.create', { type: 'taxonomy', id, name });
    return reply.status(201).send({ success: true, data: { taxonomy: { id, slug, name, terms: [] } satisfies Taxonomy } });
  });

  fastify.delete('/taxonomies/:id', manage, async (request, reply) => {
    const id = idOf(request);
    const [found] = await db.select().from(taxonomies).where(eq(taxonomies.id, id));
    if (!found) throw notFound('Not found');
    // Terms and their assignments go with it
    await db.delete(taxonomies).where(eq(taxonomies.id, id));
    await audit(request, 'taxonomy.delete', { type: 'taxonomy', id, name: found.name });
    return reply.send({ success: true, data: { message: 'Deleted' } });
  });

  fastify.post('/taxonomies/:id/terms', manage, async (request, reply) => {
    const taxonomyId = idOf(request);
    const { name, parentId = null } = termSchema.parse(request.body);
    const [taxonomy] = await db.select({ id: taxonomies.id }).from(taxonomies).where(eq(taxonomies.id, taxonomyId));
    if (!taxonomy) throw notFound('Not found');
    if (parentId) {
      const [parent] = await db.select({ id: terms.id }).from(terms).where(and(eq(terms.id, parentId), eq(terms.taxonomyId, taxonomyId)));
      if (!parent) throw badRequest('The parent does not exist');
    }
    const slug = generateSlug(name);
    const [taken] = await db.select({ id: terms.id }).from(terms).where(and(eq(terms.taxonomyId, taxonomyId), eq(terms.locale, ''), eq(terms.slug, slug)));
    if (!slug || taken) throw conflict('There is already one with this name');
    const id = randomUUID();
    await db.insert(terms).values({ id, taxonomyId, name, slug, parentId });
    await audit(request, 'term.create', { type: 'term', id, name });
    return reply.status(201).send({ success: true, data: { term: { id, name, slug, parentId } } });
  });

  /** PUT /content-types/terms/:id - Another name, as a translation needs. The address stays */
  fastify.put('/terms/:id', manage, async (request, reply) => {
    const id = idOf(request);
    const { name } = renameSchema.parse(request.body);
    const [term] = await db.select({ name: terms.name }).from(terms).where(eq(terms.id, id));
    if (!term) throw notFound('Not found');
    await db.update(terms).set({ name }).where(eq(terms.id, id));
    await audit(request, 'term.update', { type: 'term', id, name }, { from: term.name });
    return reply.send({ success: true, data: { message: 'Saved' } });
  });

  fastify.delete('/terms/:id', manage, async (request, reply) => {
    const id = idOf(request);
    const [term] = await db.select().from(terms).where(eq(terms.id, id));
    if (!term) throw notFound('Not found');
    await db.batch([
      db.update(terms).set({ parentId: term.parentId }).where(eq(terms.parentId, id)),
      db.delete(terms).where(eq(terms.id, id)),
    ]);
    await audit(request, 'term.delete', { type: 'term', id, name: term.name });
    return reply.send({ success: true, data: { message: 'Deleted' } });
  });
}
