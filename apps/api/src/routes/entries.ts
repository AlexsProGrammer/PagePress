// Entries of content types. Every route checks the permission of the type of the entry it is about.
// Drafts, publishing and revisions are in page-versions.ts, registered under the same prefix

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { eq, inArray } from 'drizzle-orm';
import { WALL_TIME_PATTERN, contentPermission, type BulkResult, type ContentAction, type ContentType, type Permission } from '@pagepress/types';
import { db } from '../lib/db.js';
import { entries, entryTerms } from '../lib/schema.js';
import { requireAuth, requireContent } from '../middleware/auth.js';
import { assertPermissions } from '../lib/permissions.js';
import { audit } from '../lib/activity-log.js';
import { AppError, CONTENT_BODY_LIMIT } from '../lib/errors.js';
import { booleanQuery } from '../lib/validation.js';
import { getType } from '../lib/content-types.js';
import {
  createEntry, duplicateEntry, entryTitles, getEntry, listEntries, publishEntry, trashEntries, unpublishEntry, updateEntry,
  type LoadedEntry,
} from '../lib/entries.js';
import { schedulePage } from '../lib/scheduling.js';

const values = z.record(z.string(), z.unknown());
const id = z.string().min(1).max(100);
const title = z.string().min(1).max(255);
const slug = z.string().min(1).max(255);
const termIds = z.array(id).max(100);

const listSchema = z.object({
  type: z.string().min(1).max(40),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  search: z.string().max(200).optional(),
  published: booleanQuery.optional(),
  changed: booleanQuery.optional(),
  term: id.optional(),
  sortBy: z.string().max(60).optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
  /** `field:op:value`, such as `price:gte:10`. May be repeated */
  filter: z.union([z.string(), z.array(z.string()).max(5)]).optional(),
}).strict();

const filterSchema = z.string().max(300).transform((text, ctx) => {
  const [field, op, ...rest] = text.split(':');
  const parsed = z.object({ field: z.string().min(1), op: z.enum(['eq', 'gte', 'lte', 'contains']), value: z.string() })
    .safeParse({ field, op, value: rest.join(':') });
  if (parsed.success && rest.length > 0) return parsed.data;
  ctx.addIssue({ code: 'custom', message: 'A filter is field:eq|gte|lte|contains:value' });
  return z.NEVER;
});

const createSchema = z.strictObject({
  type: z.string().min(1).max(40),
  title,
  slug: slug.optional(),
  data: values.optional(),
  contentJson: values.optional(),
  published: z.boolean().optional(),
  termIds: termIds.optional(),
});

const updateSchema = z.strictObject({
  title: title.optional(),
  slug: slug.optional(),
  headerTemplateId: id.nullable().optional(),
  footerTemplateId: id.nullable().optional(),
  termIds: termIds.optional(),
  data: values.optional(),
  baseVersion: z.number().int().positive().optional(),
});

const bulkSchema = z.strictObject({ action: z.enum(['publish', 'unpublish', 'delete']), ids: z.array(id).min(1).max(100) });

function assertType(request: FastifyRequest, type: string, ...actions: ContentAction[]): void {
  assertPermissions(request.user!, ...actions.map((action) => contentPermission(type, action) as Permission));
}

/** The entry of the request, for who may do all of `actions` with its type */
async function load(request: FastifyRequest, ...actions: ContentAction[]): Promise<LoadedEntry> {
  const entry = await getEntry(z.object({ id }).parse(request.params).id);
  assertType(request, entry.type, ...actions);
  return entry;
}

/** What the admin reads of one entry */
async function toResponse(request: FastifyRequest, entry: LoadedEntry) {
  const { fields, draftData, ...shown } = entry;
  // Kept for the server
  for (const key of ['typeInfo', 'trashed', 'settings'] as const) delete (shown as Partial<LoadedEntry>)[key];
  const data = draftData ?? entry.data;
  const referred = fields.filter((field) => field.type === 'relation').flatMap((field) => {
    // Titles only of types that the user may read
    if (!request.user!.permissions.includes(contentPermission(field.target!, 'read') as Permission)) return [];
    return (data[field.key] as string[] | undefined) ?? [];
  });
  const assigned = await db.select({ termId: entryTerms.termId }).from(entryTerms).where(eq(entryTerms.entryId, entry.id));
  // What the form and the builder show: the draft, or else what is published
  return { ...shown, data, hasDraft: draftData !== null || entry.draftJson !== null, isHomepage: false, termIds: assigned.map((row) => row.termId), relations: await entryTitles(referred) };
}

export async function entriesRoutes(fastify: FastifyInstance): Promise<void> {
  const can = (...actions: ContentAction[]) => ({ preHandler: [requireAuth, requireContent(actions)] });
  const content = (action: ContentAction) => ({ ...can(action), bodyLimit: CONTENT_BODY_LIMIT });

  fastify.get('/', can('read'), async (request, reply) => {
    const { type: typeSlug, filter, ...query } = listSchema.parse(request.query);
    assertType(request, typeSlug, 'read');
    const type: ContentType = await getType(typeSlug);
    const filters = [filter ?? []].flat().map((text) => filterSchema.parse(text));
    return reply.send({ success: true, data: await listEntries(type, { ...query, filters }) });
  });

  fastify.get('/:id', can('read'), async (request, reply) => {
    const entry = await load(request, 'read');
    return reply.send({ success: true, data: { entry: await toResponse(request, entry) } });
  });

  fastify.post('/', content('create'), async (request, reply) => {
    const { type: typeSlug, ...input } = createSchema.parse(request.body);
    assertType(request, typeSlug, 'create');
    if (input.published) assertType(request, typeSlug, 'publish');
    const entry = await createEntry(request.user!, await getType(typeSlug), input);
    await audit(request, 'entry.create', { type: 'entry', id: entry.id, name: entry.title }, { type: typeSlug });
    return reply.status(201).send({ success: true, data: { entry: await toResponse(request, entry) } });
  });

  fastify.put('/:id', content('update'), async (request, reply) => {
    const body = updateSchema.parse(request.body);
    const current = await load(request, 'update');
    const saved = await updateEntry(request.user!, current, body);
    // Saves of values alone are drafts, which are not logged, as with pages
    if (body.data === undefined || Object.keys(body).some((key) => key !== 'data' && key !== 'baseVersion')) {
      await audit(request, 'entry.update', { type: 'entry', id: saved.id, name: saved.title }, { type: saved.type });
    }
    return reply.send({ success: true, data: { entry: await toResponse(request, saved) } });
  });

  /** `at` is the time on a clock in the time zone of the site, null cancels */
  fastify.put('/:id/schedule', can('publish'), async (request, reply) => {
    const { at } = z.strictObject({ at: z.string().regex(WALL_TIME_PATTERN, 'Enter a date and a time').nullable() }).parse(request.body);
    const entry = await load(request, 'publish');
    const scheduledAt = await schedulePage(entry.id, request.user!.id, at, entries as never);
    await audit(request, at ? 'entry.schedule' : 'entry.unschedule', { type: 'entry', id: entry.id, name: entry.title },
      at ? { at: scheduledAt!.toISOString() } : undefined);
    return reply.send({ success: true, data: { scheduledAt } });
  });

  fastify.delete('/:id', can('delete'), async (request, reply) => {
    const entry = await load(request, 'delete');
    await trashEntries([entry], { user: request.user!, ip: request.ip });
    return reply.send({ success: true, data: { message: 'Moved to the trash' } });
  });

  fastify.post('/:id/duplicate', can('create'), async (request, reply) => {
    const entry = await load(request, 'create');
    const copy = await duplicateEntry(request.user!, entry);
    await audit(request, 'entry.duplicate', { type: 'entry', id: copy.id, name: copy.title }, { from: entry.id });
    return reply.status(201).send({ success: true, data: { entry: await toResponse(request, copy) } });
  });

  /** One action on several entries. Each one that cannot be done is named with its reason */
  fastify.post('/bulk', can('publish', 'delete'), async (request, reply) => {
    const { action, ids } = bulkSchema.parse(request.body);
    const user = request.user!;
    const found = new Set((await db.select({ id: entries.id }).from(entries).where(inArray(entries.id, ids))).map((row) => row.id));
    const data: BulkResult = { done: [], failed: [] };
    for (const entryId of ids) {
      let name = entryId;
      try {
        if (!found.has(entryId)) throw new AppError(404, 'NOT_FOUND', 'Entry not found');
        const entry = await getEntry(entryId);
        name = entry.title;
        assertType(request, entry.type, action === 'delete' ? 'delete' : 'publish');
        const origin = { user, ip: request.ip, bulk: true };
        if (action === 'delete') await trashEntries([entry], origin);
        else if (action === 'publish') await publishEntry(user, entry, undefined, origin);
        else await unpublishEntry(entry, origin);
        data.done.push(entryId);
      } catch (error) {
        if (error instanceof z.ZodError) data.failed.push({ id: entryId, title: name, message: error.issues[0]!.message });
        else if (error instanceof AppError) data.failed.push({ id: entryId, title: name, message: error.message });
        else throw error;
      }
    }
    // What was done is logged by the hooks
    return reply.send({ success: true, data });
  });
}
