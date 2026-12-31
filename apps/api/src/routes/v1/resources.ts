// What the public API offers: entries, pages, media, forms and members. The same functions as in the
// admin do the work, with the permissions of the key

import { z } from 'zod';
import { and, eq, isNull, inArray, ne, sql, type SQL } from 'drizzle-orm';
import { accessSchema, contentPermission, MEMBER_STATUSES, SUBMISSION_STATUSES, type Permission } from '@pagepress/types';
import { db } from '../../lib/db.js';
import { entries, entryTerms, formSubmissions, media, members, pages } from '../../lib/schema.js';
import { audit } from '../../lib/activity-log.js';
import { assertPermissions } from '../../lib/permissions.js';
import { badRequest, CONTENT_BODY_LIMIT, notFound } from '../../lib/errors.js';
import { getType, listTypes } from '../../lib/content-types.js';
import { createEntry, filterCondition, getEntry, publishEntry, trashEntries, unpublishEntry, updateEntry, type LoadedEntry } from '../../lib/entries.js';
import { getPage, publishPage, saveDraft, unpublishPage } from '../../lib/page-service.js';
import { createPageFrom, updatePageFrom } from '../../lib/page-write.js';
import { trashPages } from '../../lib/trash.js';
import { toMediaItem } from '../../lib/media-library.js';
import { deleteSubmissions, listForms, setStatus, view } from '../../lib/submissions.js';
import { toView } from '../../lib/members.js';
import { removeMedia, uploadMedia } from '../media.js';
import { defineRoute, listQuery, paging, select, type ApiRoute } from './framework.js';

const flag = z.enum(['true', 'false']).transform((value) => value === 'true');
const like = (column: SQL | typeof pages.title, text: string) => sql`${column} LIKE ${`%${text.replace(/[\\%_]/g, '\\$&')}%`} ESCAPE '\\'`;
const values = z.record(z.string(), z.unknown());
const title = z.string().min(1).max(255);
const slug = z.string().min(1).max(255);
const termIds = z.array(z.string().min(1).max(100)).max(100);
const nothing = z.strictObject({}).optional();

// ─── Entries ───────────────────────────────────────────────────────────

const filterText = z.string().max(300).transform((text, ctx) => {
  const [field, op, ...rest] = text.split(':');
  const parsed = z.object({ field: z.string().min(1), op: z.enum(['eq', 'gte', 'lte', 'contains']) }).safeParse({ field, op });
  if (parsed.success && rest.length > 0) return { ...parsed.data, value: rest.join(':') };
  ctx.addIssue({ code: 'custom', message: 'A filter is field:eq|gte|lte|contains:value' });
  return z.NEVER;
});

/** Published values. Drafts only for keys that may change the entry */
function entryOut(entry: typeof entries.$inferSelect, type: string, drafts: boolean) {
  return {
    id: entry.id, type, title: entry.title, slug: entry.slug, path: entry.path, published: entry.published,
    data: entry.data, createdAt: entry.createdAt, updatedAt: entry.updatedAt, publishedAt: entry.publishedAt,
    ...(drafts && { draftData: entry.draftData, hasDraft: entry.draftData !== null || entry.draftJson !== null }),
  };
}

/** The entry of the address, which must be of the type in the address */
async function entryOf(params: Record<string, string>): Promise<LoadedEntry> {
  const entry = await getEntry(params.id!);
  if (entry.type !== params.type) throw notFound('Entry not found');
  return entry;
}

const canDraft = (permissions: readonly string[], type: string) => permissions.includes(contentPermission(type, 'update'));

async function fullEntry(id: string, permissions: readonly string[]) {
  const entry = await getEntry(id);
  const assigned = await db.select({ termId: entryTerms.termId }).from(entryTerms).where(eq(entryTerms.entryId, id));
  return { ...entryOut(entry, entry.type, canDraft(permissions, entry.type)), contentJson: entry.contentJson, termIds: assigned.map((row) => row.termId) };
}

const entryRoutes: ApiRoute[] = [
  defineRoute({
    method: 'GET', url: '/content-types', summary: 'The content types this key may read, with their fields', permission: null,
    handler: async ({ request }) => (await listTypes())
      .filter((type) => request.user!.permissions.includes(contentPermission(type.slug, 'read') as Permission))
      .map(({ slug: typeSlug, name, fields }) => ({ slug: typeSlug, name, fields })),
  }),
  defineRoute({
    method: 'GET', url: '/entries/:type', summary: 'List entries of a type', permission: 'content.{type}.read',
    query: z.strictObject({
      ...listQuery(['createdAt', 'updatedAt', 'title']),
      search: z.string().max(200).optional(),
      published: flag.optional(),
      term: z.string().max(100).optional(),
      filter: z.union([filterText, z.array(filterText).max(5)]).optional(),
    }),
    handler: async ({ request, params, query }) => {
      const type = await getType(params.type!);
      const page = paging(query, { createdAt: entries.createdAt, updatedAt: entries.updatedAt, title: entries.title }, entries.id);
      const drafts = canDraft(request.user!.permissions, type.slug);
      const rows = await db.select().from(entries).where(and(
        eq(entries.typeId, type.id), isNull(entries.deletedAt), page.after,
        query.search ? like(entries.title as never, query.search) : undefined,
        query.published === undefined ? undefined : eq(entries.published, query.published),
        query.term ? sql`${entries.id} IN (SELECT ${entryTerms.entryId} FROM ${entryTerms} WHERE ${entryTerms.termId} = ${query.term})` : undefined,
        ...[query.filter ?? []].flat().map((filter) => filterCondition(type, filter)),
      )).orderBy(...page.orderBy).limit(page.limit);
      return page.answer(rows, (row) => entryOut(row, type.slug, drafts));
    },
  }),
  defineRoute({
    method: 'GET', url: '/entries/:type/:id', summary: 'One entry', permission: 'content.{type}.read',
    query: z.strictObject({ fields: z.string().max(1000).optional() }),
    handler: async ({ request, params, query }) => select(await fullEntry((await entryOf(params)).id, request.user!.permissions), query.fields),
  }),
  defineRoute({
    method: 'POST', url: '/entries/:type', summary: 'Create an entry. With published: true it also needs the publish permission', permission: 'content.{type}.create',
    status: 201, bodyLimit: CONTENT_BODY_LIMIT,
    body: z.strictObject({ title, slug: slug.optional(), data: values.optional(), contentJson: values.optional(), published: z.boolean().optional(), termIds: termIds.optional() }),
    handler: async ({ request, params, body }) => {
      if (body.published) assertPermissions(request.user!, contentPermission(params.type!, 'publish') as Permission);
      const entry = await createEntry(request.user!, await getType(params.type!), body);
      await audit(request, 'entry.create', { type: 'entry', id: entry.id, name: entry.title }, { type: params.type });
      return fullEntry(entry.id, request.user!.permissions);
    },
  }),
  defineRoute({
    method: 'PUT', url: '/entries/:type/:id', summary: 'Change an entry. The named values of data are saved as a draft, publish makes it live', permission: 'content.{type}.update',
    body: z.strictObject({ title: title.optional(), slug: slug.optional(), data: values.optional(), termIds: termIds.optional() }),
    handler: async ({ request, params, body }) => {
      const current = await entryOf(params);
      const data = body.data && { ...(current.draftData ?? current.data), ...body.data };
      const entry = await updateEntry(request.user!, current, { ...body, data, baseVersion: data ? current.version : undefined });
      await audit(request, 'entry.update', { type: 'entry', id: entry.id, name: entry.title }, { type: params.type });
      return fullEntry(entry.id, request.user!.permissions);
    },
  }),
  defineRoute({
    method: 'POST', url: '/entries/:type/:id/publish', summary: 'Publish an entry and its draft', permission: 'content.{type}.publish', body: nothing,
    handler: async ({ request, params }) => {
      const entry = await entryOf(params);
      await publishEntry(request.user!, entry, undefined, { ip: request.ip });
      return fullEntry(entry.id, request.user!.permissions);
    },
  }),
  defineRoute({
    method: 'POST', url: '/entries/:type/:id/unpublish', summary: 'Take an entry offline', permission: 'content.{type}.publish', body: nothing,
    handler: async ({ request, params }) => {
      const entry = await entryOf(params);
      await unpublishEntry(entry, { user: request.user!, ip: request.ip });
      return fullEntry(entry.id, request.user!.permissions);
    },
  }),
  defineRoute({
    method: 'DELETE', url: '/entries/:type/:id', summary: 'Move an entry to the trash', permission: 'content.{type}.delete',
    handler: async ({ request, params }) => {
      await trashEntries([await entryOf(params)], { user: request.user!, ip: request.ip });
      return null;
    },
  }),
];

// ─── Pages ─────────────────────────────────────────────────────────────

function pageOut(page: typeof pages.$inferSelect) {
  return {
    id: page.id, title: page.title, slug: page.slug, path: page.isHomepage ? '/' : page.path, parentId: page.parentId,
    published: page.published, isHomepage: page.isHomepage, createdAt: page.createdAt, updatedAt: page.updatedAt, publishedAt: page.publishedAt,
  };
}

/** A page, not a template: templates have their own permissions and are not in this API */
async function pageOf(id: string) {
  const page = await getPage(id);
  if (page.type !== 'page') throw notFound('Page not found');
  return page;
}

async function fullPage(id: string, permissions: readonly string[]) {
  const page = await pageOf(id);
  return {
    ...pageOut(page), contentJson: page.contentJson,
    ...(permissions.includes('pages.update') && { draftJson: page.draftJson }),
  };
}

const pageRoutes: ApiRoute[] = [
  defineRoute({
    method: 'GET', url: '/pages', summary: 'List pages', permission: 'pages.read',
    query: z.strictObject({ ...listQuery(['createdAt', 'updatedAt', 'title']), search: z.string().max(200).optional(), published: flag.optional(), parentId: z.string().max(100).optional() }),
    handler: async ({ query }) => {
      const page = paging(query, { createdAt: pages.createdAt, updatedAt: pages.updatedAt, title: pages.title }, pages.id);
      const rows = await db.select().from(pages).where(and(
        eq(pages.type, 'page'), isNull(pages.deletedAt), page.after,
        query.search ? like(pages.title, query.search) : undefined,
        query.published === undefined ? undefined : eq(pages.published, query.published),
        query.parentId ? eq(pages.parentId, query.parentId) : undefined,
      )).orderBy(...page.orderBy).limit(page.limit);
      return page.answer(rows, pageOut);
    },
  }),
  defineRoute({
    method: 'GET', url: '/pages/:id', summary: 'One page with its content', permission: 'pages.read',
    query: z.strictObject({ fields: z.string().max(1000).optional() }),
    handler: async ({ request, params, query }) => select(await fullPage(params.id!, request.user!.permissions), query.fields),
  }),
  defineRoute({
    method: 'POST', url: '/pages', summary: 'Create a page. With published: true it also needs pages.publish', permission: 'pages.create',
    status: 201, bodyLimit: CONTENT_BODY_LIMIT,
    body: z.strictObject({ title, slug: slug.optional(), contentJson: values.optional(), published: z.boolean().default(false), parentId: z.string().max(100).nullable().optional() }),
    handler: async ({ request, body }) => {
      const created = await createPageFrom(request, { ...body, type: 'page', isHomepage: false });
      return fullPage(created.id, request.user!.permissions);
    },
  }),
  defineRoute({
    method: 'PUT', url: '/pages/:id', summary: 'Change a page. contentJson is saved as a draft', permission: 'pages.update', bodyLimit: CONTENT_BODY_LIMIT,
    body: z.strictObject({ title: title.optional(), slug: slug.optional(), parentId: z.string().max(100).nullable().optional(), contentJson: values.optional() }),
    handler: async ({ request, params, body }) => {
      const { contentJson, ...meta } = body;
      const page = await pageOf(params.id!);
      // The content first: it is the part that is checked most
      if (contentJson) await saveDraft(request.user!, page, { contentJson, baseVersion: page.version });
      if (Object.keys(meta).length > 0) await updatePageFrom(request, page.id, meta);
      else await audit(request, 'page.update', { type: 'page', id: page.id, name: page.title });
      return fullPage(page.id, request.user!.permissions);
    },
  }),
  defineRoute({
    method: 'POST', url: '/pages/:id/publish', summary: 'Publish a page and its draft', permission: 'pages.publish', body: nothing,
    handler: async ({ request, params }) => {
      await publishPage(request.user!, await pageOf(params.id!), undefined, undefined, { ip: request.ip });
      return fullPage(params.id!, request.user!.permissions);
    },
  }),
  defineRoute({
    method: 'POST', url: '/pages/:id/unpublish', summary: 'Take a page offline', permission: 'pages.publish', body: nothing,
    handler: async ({ request, params }) => {
      if ((await pageOf(params.id!)).isHomepage) throw badRequest('The homepage must stay published');
      await unpublishPage(params.id!, { user: request.user!, ip: request.ip });
      return fullPage(params.id!, request.user!.permissions);
    },
  }),
  defineRoute({
    method: 'DELETE', url: '/pages/:id', summary: 'Move a page to the trash', permission: 'pages.delete',
    handler: async ({ request, params }) => {
      await pageOf(params.id!);
      const { failed } = await trashPages([params.id!], { user: request.user!, ip: request.ip });
      if (failed[0]) throw failed[0].error;
      return null;
    },
  }),
];

// ─── Media ─────────────────────────────────────────────────────────────

async function mediaOf(id: string) {
  const [row] = await db.select().from(media).where(eq(media.id, id));
  if (!row) throw notFound('Media not found');
  return row;
}

const mediaRoutesV1: ApiRoute[] = [
  defineRoute({
    method: 'GET', url: '/media', summary: 'List files', permission: 'media.read',
    query: z.strictObject({ ...listQuery(['createdAt', 'originalName']), search: z.string().max(200).optional(), mimeType: z.string().max(100).optional() }),
    handler: async ({ query }) => {
      const page = paging(query, { createdAt: media.createdAt, originalName: media.originalName }, media.id);
      const rows = await db.select().from(media).where(and(
        page.after,
        query.search ? like(media.originalName as never, query.search) : undefined,
        query.mimeType ? eq(media.mimeType, query.mimeType) : undefined,
      )).orderBy(...page.orderBy).limit(page.limit);
      return page.answer(rows, toMediaItem);
    },
  }),
  defineRoute({
    method: 'GET', url: '/media/:id', summary: 'One file', permission: 'media.read',
    handler: async ({ params }) => toMediaItem(await mediaOf(params.id!)),
  }),
  defineRoute({
    method: 'POST', url: '/media', summary: 'Upload a file', permission: 'media.create', upload: true, status: 201,
    handler: async ({ request }) => {
      if (!request.isMultipart()) throw badRequest('Send the file as multipart/form-data');
      return uploadMedia(request, request.user!);
    },
  }),
  defineRoute({
    method: 'PUT', url: '/media/:id', summary: 'Change title, alternative text and who can see a file', permission: 'media.update',
    body: z.strictObject({ title: z.string().max(200).nullable().optional(), altText: z.string().max(500).nullable().optional(), access: accessSchema.nullable().optional() }),
    handler: async ({ request, params, body }) => {
      // Changing who sees a file moves it, which the admin does with a warning
      if (body.access !== undefined) throw badRequest('Who can see a file is changed in the admin');
      const row = await mediaOf(params.id!);
      await db.update(media).set({ title: body.title, altText: body.altText }).where(eq(media.id, row.id));
      await audit(request, 'media.update', { type: 'media', id: row.id, name: row.originalName });
      return toMediaItem(await mediaOf(row.id));
    },
  }),
  defineRoute({
    method: 'DELETE', url: '/media/:id', summary: 'Delete a file. A file that is used needs force=true', permission: 'media.delete',
    query: z.strictObject({ force: flag.optional() }),
    handler: async ({ request, params, query }) => {
      await removeMedia(params.id!, query.force ?? false, request.user!, request.ip);
      return null;
    },
  }),
];

// ─── Forms ─────────────────────────────────────────────────────────────

const formRoutes: ApiRoute[] = [
  defineRoute({ method: 'GET', url: '/forms', summary: 'The forms that have messages', permission: 'forms.read', handler: () => listForms() }),
  defineRoute({
    method: 'GET', url: '/forms/submissions', summary: 'Messages. Spam only when asked for', permission: 'forms.read',
    query: z.strictObject({ ...listQuery(['createdAt']), formId: z.string().max(200).optional(), status: z.enum(SUBMISSION_STATUSES).optional() }),
    handler: async ({ query }) => {
      const page = paging(query, { createdAt: formSubmissions.createdAt }, formSubmissions.id);
      const rows = await db.select().from(formSubmissions).where(and(
        page.after,
        query.formId ? eq(formSubmissions.formId, query.formId) : undefined,
        query.status ? eq(formSubmissions.status, query.status) : ne(formSubmissions.status, 'spam'),
      )).orderBy(...page.orderBy).limit(page.limit);
      return page.answer(rows, view);
    },
  }),
  defineRoute({
    method: 'PUT', url: '/forms/submissions/:id', summary: 'Mark a message as new, read or spam', permission: 'forms.update',
    body: z.strictObject({ status: z.enum(SUBMISSION_STATUSES) }),
    handler: async ({ request, params, body }) => {
      if (await setStatus([params.id!], body.status) === 0) throw notFound('Message not found');
      await audit(request, 'form.status', { type: 'form_submission', id: params.id }, { status: body.status });
      return null;
    },
  }),
  defineRoute({
    method: 'DELETE', url: '/forms/submissions/:id', summary: 'Delete a message and its files', permission: 'forms.delete',
    handler: async ({ request, params }) => {
      if (await deleteSubmissions([params.id!]) === 0) throw notFound('Message not found');
      await audit(request, 'form.delete', { type: 'form_submission', id: params.id });
      return null;
    },
  }),
];

// ─── Members ───────────────────────────────────────────────────────────

const memberRoutes: ApiRoute[] = [
  defineRoute({
    method: 'GET', url: '/members', summary: 'List visitor accounts', permission: 'members.read',
    query: z.strictObject({ ...listQuery(['createdAt', 'name', 'email']), search: z.string().max(200).optional(), status: z.enum(MEMBER_STATUSES).optional() }),
    handler: async ({ query }) => {
      const page = paging(query, { createdAt: members.createdAt, name: members.name, email: members.email }, members.id);
      const rows = await db.select().from(members).where(and(
        page.after,
        query.search ? sql`(${like(members.name as never, query.search)} OR ${like(members.email as never, query.search)})` : undefined,
        query.status ? eq(members.status, query.status) : undefined,
      )).orderBy(...page.orderBy).limit(page.limit);
      const views = new Map((await toView(rows)).map((item) => [item.id, item]));
      return page.answer(rows, (row) => views.get(row.id)!);
    },
  }),
  defineRoute({
    method: 'GET', url: '/members/:id', summary: 'One visitor account', permission: 'members.read',
    handler: async ({ params }) => {
      const rows = await db.select().from(members).where(inArray(members.id, [params.id!]));
      if (rows.length === 0) throw notFound('Member not found');
      return (await toView(rows))[0];
    },
  }),
];

export const resourceRoutes: ApiRoute[] = [...entryRoutes, ...pageRoutes, ...mediaRoutesV1, ...formRoutes, ...memberRoutes];
