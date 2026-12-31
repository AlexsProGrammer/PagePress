// PagePress v0.0.37 - 2026-12-30
// Media library: upload, search, folders, replace, and deletion that shows where a file is used

import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { MultipartFile } from '@fastify/multipart';
import { z } from 'zod';
import { booleanQuery } from '../lib/validation.js';
import { and, asc, count, desc, eq, isNull, or, sql, type SQL } from 'drizzle-orm';
import * as fs from 'fs/promises';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { accessSchema, focalPointSchema, MEDIA_KINDS, uploadUrl, type Access, type MediaKind } from '@pagepress/types';
import { db, getPrivateUploadsDir, getUploadsDir } from '../lib/db.js';
import { media, mediaFolders } from '../lib/schema.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { AppError, badRequest, notFound } from '../lib/errors.js';
import { audit } from '../lib/activity-log.js';
import { getSettings } from '../lib/settings-service.js';
import {
  baseNameOf, detectUpload, filesOf, newBaseName, receiveToTemp, removeFiles, storeUpload,
  type StoredFile,
} from '../lib/media-files.js';
import { findMediaUsage, toMediaItem } from '../lib/media-library.js';
import { hooks } from '../lib/hooks.js';
import type { SafeUser } from '@pagepress/types';

const MB = 1024 * 1024;

const kindSchema = z.enum(MEDIA_KINDS);
const SORTS = ['newest', 'oldest', 'name', 'size'] as const;

/** `folder`: a folder ID, `none` for files outside every folder, or left out for all files */
const listQuerySchema = z.strictObject({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(24),
  kind: kindSchema.optional(),
  folder: z.string().min(1).max(100).optional(),
  search: z.string().trim().max(200).optional(),
  sort: z.enum(SORTS).optional().default('newest'),
  /** Images that have no alternative text yet */
  altMissing: booleanQuery.optional(),
});

const uploadFieldsSchema = z.strictObject({
  title: z.string().trim().max(200).optional(),
  altText: z.string().max(500).optional(),
  folderId: z.string().min(1).max(100).optional(),
});

const updateSchema = z.strictObject({
  title: z.string().trim().max(200).nullable().optional(),
  altText: z.string().max(500).nullable().optional(),
  folderId: z.string().min(1).max(100).nullable().optional(),
  access: accessSchema.nullable().optional(),
  focalPoint: focalPointSchema.nullable().optional(),
});

const folderSchema = z.strictObject({
  name: z.string().trim().min(1, 'Enter a folder name').max(100),
});

async function log(request: FastifyRequest, action: string, id: string | null, name: string, details?: Record<string, unknown>) {
  await audit(request, `media.${action}`, { type: 'media', id: id ?? undefined, name: name }, details);
}

/** The kind as a condition on the MIME type. Documents are PDFs */
function kindCondition(kind: MediaKind): SQL {
  if (kind === 'document') return eq(media.mimeType, 'application/pdf');
  return sql`${media.mimeType} LIKE ${`${kind}/%`}`;
}

/** Text in the name, title or alternative text. The characters LIKE treats specially are escaped */
function searchCondition(term: string): SQL {
  const pattern = `%${term.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
  return or(
    sql`${media.originalName} LIKE ${pattern} ESCAPE '\\'`,
    sql`${media.title} LIKE ${pattern} ESCAPE '\\'`,
    sql`${media.altText} LIKE ${pattern} ESCAPE '\\'`,
  )!;
}

const SORT_ORDER = {
  newest: [desc(media.createdAt), desc(media.id)],
  oldest: [asc(media.createdAt), asc(media.id)],
  name: [asc(media.originalName), asc(media.id)],
  size: [desc(media.size), asc(media.id)],
} as const;

/**
 * Reads the parts of a multipart request. Fields are read before the file, so the client sends them first.
 * `handle` gets the file and the fields, and its result is returned
 */
async function withUploadedFile<T>(
  request: FastifyRequest,
  handle: (file: MultipartFile, fields: Record<string, string>) => Promise<T>,
): Promise<T> {
  const fields: Record<string, string> = {};
  for await (const part of request.parts()) {
    if (part.type === 'field') {
      fields[part.fieldname] = String(part.value);
      continue;
    }
    return handle(part, fields);
  }
  throw badRequest('No file uploaded');
}

/**
 * Receives a file to a temporary place, checks it against the settings and stores it.
 * `sameTypeAs` is set for a replacement: a file of another type is refused before anything is stored.
 * The temporary file is removed on every path
 */
async function receiveAndStore(
  file: MultipartFile,
  options: { user: SafeUser; originalName: string; replaces?: string; base?: string; sameTypeAs?: string; dir?: string },
): Promise<StoredFile & { originalName: string }> {
  const settings = await getSettings();
  const dir = options.dir ?? getUploadsDir();
  const temp = await receiveToTemp(file.file, dir, settings.mediaMaxUploadMb * MB);
  try {
    const type = await detectUpload(temp, settings.mediaAllowedKinds);
    if (options.sameTypeAs && type.mime !== options.sameTypeAs) {
      // The address keeps its extension, so the new file must be the same type
      throw badRequest(`A replacement must be the same type of file (${options.sameTypeAs})`);
    }
    // Guards may refuse the file or rename it, before it is stored
    const checked = await hooks.filters.apply(
      'media.beforeUpload',
      { originalName: options.originalName, mimeType: type.mime, size: (await fs.stat(temp)).size },
      { user: options.user, replaces: options.replaces ?? null },
    );
    const stored = await storeUpload({ temp, type, base: options.base ?? newBaseName(), dir });
    return { ...stored, originalName: checked.originalName };
  } catch (error) {
    await fs.rm(temp, { force: true });
    throw error;
  }
}

/** Files that not everyone may see are outside of the folder that is served as it is */
const dirOf = (access: unknown) => (access ? getPrivateUploadsDir() : getUploadsDir());

/** Change who may see a file. It moves and gets another address, so places that use it are named first */
async function setAccess(row: typeof media.$inferSelect, access: Access | null, force: boolean): Promise<void> {
  if (!row.access !== !access) {
    const usage = await findMediaUsage(row.filename);
    if (usage.length > 0 && !force) {
      throw new AppError(409, 'IN_USE', 'This file is used, and its address changes. Change anyway, then choose it again there', { usage });
    }
    for (const name of filesOf(row)) {
      await fs.rename(path.join(dirOf(row.access), name), path.join(dirOf(access), name))
        .catch((error: NodeJS.ErrnoException) => { if (error.code !== 'ENOENT') throw error; });
    }
  }
  await db.update(media).set({ access, url: uploadUrl(row.filename, !!access) }).where(eq(media.id, row.id));
}

async function requireItem(id: string) {
  const [row] = await db.select().from(media).where(eq(media.id, id)).limit(1);
  if (!row) throw notFound('Media not found');
  return row;
}

async function requireFolder(id: string) {
  const [row] = await db.select({ id: mediaFolders.id }).from(mediaFolders).where(eq(mediaFolders.id, id)).limit(1);
  if (!row) throw badRequest('The folder does not exist');
  return row;
}

/** A name shown in the log. Browsers send the path too, so only the file name is kept */
function originalNameOf(file: MultipartFile): string {
  return path.basename(file.filename || 'upload').slice(0, 255) || 'upload';
}

/** Store the file of a multipart request as a new media item. The public API uses it too */
export async function uploadMedia(request: FastifyRequest, user: SafeUser) {
  return withUploadedFile(request, async (file, rawFields) => {
    const fields = uploadFieldsSchema.parse(rawFields);
    if (fields.folderId) await requireFolder(fields.folderId);
    const stored = await receiveAndStore(file, { user, originalName: originalNameOf(file) });
    const id = await insertMedia(user, stored, fields);
    const created = await requireItem(id);
    await hooks.actions.emit('media.uploaded', { media: toMediaItem(created), user, ip: request.ip });
    return toMediaItem(created);
  });
}

/** The row of a stored file */
export async function insertMedia(
  user: SafeUser,
  stored: StoredFile & { originalName: string },
  fields: { title?: string; altText?: string; folderId?: string; access?: Access | null } = {},
): Promise<string> {
  const id = randomUUID();
  await db.insert(media).values({
    id,
    filename: stored.filename,
    originalName: stored.originalName,
    title: fields.title || null,
    url: uploadUrl(stored.filename, !!fields.access),
    access: fields.access ?? null,
    mimeType: stored.mimeType,
    size: stored.size,
    width: stored.width,
    height: stored.height,
    altText: fields.altText || null,
    folderId: fields.folderId ?? null,
    focalPoint: null,
    variants: stored.variants,
    uploadedBy: user.id,
    createdAt: new Date(),
  });
  return id;
}

/** Delete a file that nothing uses, or anyway with `force` */
export async function removeMedia(id: string, force: boolean, user: SafeUser, ip: string): Promise<void> {
  const row = await requireItem(id);
  const usage = await findMediaUsage(row.filename);
  if (usage.length > 0 && !force) {
    throw new AppError(409, 'IN_USE', 'This file is used. Remove it from these places first, or delete it anyway', { usage });
  }
  await removeFiles(filesOf(row).map((name) => path.join(dirOf(row.access), name)));
  await db.delete(media).where(eq(media.id, id));
  await hooks.actions.emit('media.deleted', {
    media: toMediaItem(row), usedIn: usage.length, forced: force && usage.length > 0, user, ip,
  });
}

/**
 * Register media routes
 */
export async function mediaRoutes(fastify: FastifyInstance): Promise<void> {
  // ─── Reading ─────────────────────────────────────────────────────────

  /**
   * GET /media - A page of files, with the total of all files that match
   */
  fastify.get('/', { preHandler: [requireAuth, requirePermission('media.read')] }, async (request, reply) => {
    const query = listQuerySchema.parse(request.query);
    const offset = (query.page - 1) * query.limit;

    const conditions: SQL[] = [];
    if (query.kind) conditions.push(kindCondition(query.kind));
    if (query.folder === 'none') conditions.push(isNull(media.folderId));
    else if (query.folder) conditions.push(eq(media.folderId, query.folder));
    if (query.search) conditions.push(searchCondition(query.search));
    if (query.altMissing) {
      conditions.push(kindCondition('image'));
      conditions.push(or(isNull(media.altText), eq(media.altText, ''))!);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const total = (await db.select({ total: count() }).from(media).where(where))[0]?.total ?? 0;
    const rows = await db
      .select()
      .from(media)
      .where(where)
      .orderBy(...SORT_ORDER[query.sort])
      .limit(query.limit)
      .offset(offset);

    return reply.send({
      success: true,
      data: {
        media: rows.map(toMediaItem),
        pagination: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: Math.ceil(total / query.limit),
        },
      },
    });
  });

  /**
   * GET /media/folders - The folders, with the number of files in each
   */
  fastify.get('/folders', { preHandler: [requireAuth, requirePermission('media.read')] }, async (_request, reply) => {
    const folders = await db
      .select({
        id: mediaFolders.id,
        name: mediaFolders.name,
        createdAt: mediaFolders.createdAt,
        files: sql<number>`(SELECT count(*) FROM ${media} WHERE ${media.folderId} = ${mediaFolders.id})`,
      })
      .from(mediaFolders)
      .orderBy(asc(mediaFolders.name));
    return reply.send({ success: true, data: { folders } });
  });

  /**
   * GET /media/:id - One file
   */
  fastify.get('/:id', { preHandler: [requireAuth, requirePermission('media.read')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = await requireItem(id);
    return reply.send({ success: true, data: { media: toMediaItem(row) } });
  });

  /**
   * GET /media/:id/usage - The pages, drafts, templates, global elements, settings and theme that use the file
   */
  fastify.get('/:id/usage', { preHandler: [requireAuth, requirePermission('media.read')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = await requireItem(id);
    return reply.send({ success: true, data: { usage: await findMediaUsage(row.filename) } });
  });

  // ─── Upload and replace ──────────────────────────────────────────────

  /**
   * POST /media - Upload one file. Optional fields before the file: title, altText, folderId
   */
  fastify.post('/', { preHandler: [requireAuth, requirePermission('media.create')] }, async (request, reply) => {
    const user = request.user!;

    const media = await uploadMedia(request, user);
    return reply.status(201).send({ success: true, data: { media } });
  });

  /**
   * POST /media/:id/replace - Put a new file of the same type under the same address
   */
  fastify.post('/:id/replace', { preHandler: [requireAuth, requirePermission('media.create')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await requireItem(id);

    return withUploadedFile(request, async (file) => {
      const stored = await receiveAndStore(file, {
        user: request.user!,
        originalName: originalNameOf(file),
        replaces: id,
        base: baseNameOf(existing.filename),
        sameTypeAs: existing.mimeType,
        dir: dirOf(existing.access),
      });

      const { originalName } = stored;

      // Versions that the new file does not have any more are removed
      const kept = new Set(stored.variants.map((variant) => variant.filename));
      await removeFiles(existing.variants.map((variant) => variant.filename).filter((name) => !kept.has(name))
        .map((name) => path.join(dirOf(existing.access), name)));

      await db.update(media).set({
        originalName,
        size: stored.size,
        width: stored.width,
        height: stored.height,
        variants: stored.variants,
      }).where(eq(media.id, id));
      await hooks.actions.emit('media.updated', { id });
      await log(request, 'replace', id, originalName, { filename: existing.filename, size: stored.size });

      return reply.send({ success: true, data: { media: toMediaItem(await requireItem(id)) } });
    });
  });

  // ─── Changing ────────────────────────────────────────────────────────

  /**
   * PUT /media/:id - Title, alternative text, folder and focal point
   */
  fastify.put('/:id', { preHandler: [requireAuth, requirePermission('media.update')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = updateSchema.parse(request.body ?? {});
    const existing = await requireItem(id);
    if (body.folderId) await requireFolder(body.folderId);

    const changes: Partial<typeof media.$inferInsert> = {};
    if (body.title !== undefined) changes.title = body.title || null;
    if (body.altText !== undefined) changes.altText = body.altText || null;
    if (body.folderId !== undefined) changes.folderId = body.folderId;
    if (body.focalPoint !== undefined) changes.focalPoint = body.focalPoint;

    if (body.access !== undefined) {
      await setAccess(existing, body.access, (request.query as { force?: string }).force === 'true');
      await hooks.actions.emit('media.updated', { id });
      await log(request, 'access', id, existing.originalName, { access: body.access });
    }

    if (Object.keys(changes).length > 0) {
      await db.update(media).set(changes).where(eq(media.id, id));
      await hooks.actions.emit('media.updated', { id });
      await log(request, 'update', id, existing.originalName, { changed: Object.keys(changes) });
    }

    return reply.send({ success: true, data: { media: toMediaItem(await requireItem(id)) } });
  });

  // ─── Deleting ────────────────────────────────────────────────────────

  /**
   * DELETE /media/:id - Refused while a page, template, global element, setting or the theme uses the file,
   * unless `?force=true`. The refusal lists the places
   */
  fastify.delete('/:id', { preHandler: [requireAuth, requirePermission('media.delete')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const force = (request.query as { force?: string }).force === 'true';
    await removeMedia(id, force, request.user!, request.ip);

    return reply.send({ success: true, data: { message: 'Media deleted' } });
  });

  // ─── Folders ─────────────────────────────────────────────────────────

  /**
   * POST /media/folders - A new folder
   */
  fastify.post('/folders', { preHandler: [requireAuth, requirePermission('media.update')] }, async (request, reply) => {
    const body = folderSchema.parse(request.body);
    const id = (await import('crypto')).randomUUID();
    await db.insert(mediaFolders).values({ id, name: body.name });
    await log(request, 'folder.create', null, body.name);
    return reply.status(201).send({ success: true, data: { folder: { id, name: body.name } } });
  });

  /**
   * PUT /media/folders/:id - Rename a folder
   */
  fastify.put('/folders/:id', { preHandler: [requireAuth, requirePermission('media.update')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = folderSchema.parse(request.body);
    await requireFolder(id);
    await db.update(mediaFolders).set({ name: body.name }).where(eq(mediaFolders.id, id));
    await log(request, 'folder.rename', id, body.name);
    return reply.send({ success: true, data: { folder: { id, name: body.name } } });
  });

  /**
   * DELETE /media/folders/:id - The files stay in the library, outside any folder
   */
  fastify.delete('/folders/:id', { preHandler: [requireAuth, requirePermission('media.delete')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const [folder] = await db.select().from(mediaFolders).where(eq(mediaFolders.id, id)).limit(1);
    if (!folder) throw notFound('Folder not found');
    await db.update(media).set({ folderId: null }).where(eq(media.folderId, id));
    await db.delete(mediaFolders).where(eq(mediaFolders.id, id));
    await hooks.actions.emit('media.updated', { id: null });
    await log(request, 'folder.delete', id, folder.name);
    return reply.send({ success: true, data: { message: 'Folder deleted' } });
  });
}

