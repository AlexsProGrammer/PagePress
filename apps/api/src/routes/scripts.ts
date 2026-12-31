// Managed scripts: all custom code of the site in one place. Every route needs code.write; server
// scripts also need a super admin and ALLOW_SERVER_SCRIPTS

import { randomUUID } from 'crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { asc, desc, eq, inArray, max, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  SCRIPT_TEST_COOKIE, scriptInputSchema,
  type PageCodeEntry, type Script, type ScriptError, type ScriptInput, type ScriptList, type ScriptRevision,
} from '@pagepress/types';
import { db } from '../lib/db.js';
import { entries, pageSettings, pages, scriptErrors, scriptRevisions, scripts, users, type ScriptRow } from '../lib/schema.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { audit } from '../lib/activity-log.js';
import { env } from '../lib/env.js';
import { compileScript } from '../lib/server-scripts.js';
import { requestRestart } from '../lib/plugins/lifecycle.js';
import { testCookieIds } from '../lib/scripts.js';

const REVISIONS_KEPT = 50;
const CONTENT_LIMIT = 512 * 1024;

/** Newest first. Times are in seconds, so the order of writing decides between two of the same second */
const NEWEST = [desc(scriptRevisions.createdAt), desc(sql`${scriptRevisions}.rowid`)];

const orderSchema = z.strictObject({ ids: z.array(z.string().max(100)).min(1).max(1000) });
const enabledSchema = z.strictObject({ enabled: z.boolean() });
const testSchema = z.strictObject({ active: z.boolean() });
const idSchema = z.object({ id: z.string().max(100) });

const isSuperAdmin = (request: FastifyRequest) => request.user!.role === 'super_admin';

/** Server code runs with the rights of the server, so only super admins touch it, and only when allowed */
function assertMayRunServerCode(request: FastifyRequest): void {
  if (!isSuperAdmin(request)) throw forbidden('Only super admins can manage server scripts');
  if (!env.ALLOW_SERVER_SCRIPTS) throw forbidden('Server scripts are switched off. Set ALLOW_SERVER_SCRIPTS=true to use them');
}

async function findScript(request: FastifyRequest): Promise<ScriptRow> {
  const { id } = idSchema.parse(request.params);
  const [row] = await db.select().from(scripts).where(eq(scripts.id, id));
  if (!row) throw notFound('Script not found');
  return row;
}

function inputOf(row: ScriptRow): ScriptInput {
  const { name, description, type, code, src, position, loading, conditions, consentCategory, enabled } = row;
  return { name, description, type, code, src, position, loading, conditions, consentCategory, enabled };
}

const errorOf = (row: typeof scriptErrors.$inferSelect): ScriptError => ({
  id: row.id, message: row.message, line: row.line, page: row.page, createdAt: row.createdAt.toISOString(),
});

/** Server code is only shown to super admins: it can hold secrets */
function toScript(request: FastifyRequest, row: ScriptRow, lastError: ScriptError | null): Script {
  const hidden = row.type === 'server' && !isSuperAdmin(request);
  return { ...inputOf(row), ...(hidden ? { code: '' } : {}), id: row.id, sortOrder: row.sortOrder, updatedAt: row.updatedAt.toISOString(), lastError };
}

async function pageCode(): Promise<PageCodeEntry[]> {
  const rows = await db
    .select({ pageId: pages.id, title: pages.title, settings: pageSettings.settings })
    .from(pageSettings)
    .innerJoin(pages, eq(pages.id, pageSettings.pageId))
    .where(isNull(pages.deletedAt))
    .orderBy(asc(pages.title));
  rows.push(...await db.select({ pageId: entries.id, title: entries.title, settings: entries.settings })
    .from(entries).where(isNull(entries.deletedAt)).orderBy(asc(entries.title)));
  return rows.flatMap(({ pageId, title, settings }) => {
    const code = (settings?.customCode ?? {}) as Record<string, unknown>;
    const parts = (['css', 'jsHead', 'jsBody'] as const).filter((part) => typeof code[part] === 'string' && (code[part] as string).trim());
    return parts.length ? [{ pageId, title, parts }] : [];
  });
}

/** The row values and the revision of a saved state, as one batch */
function revisionOf(scriptId: string, data: ScriptInput, userId: string) {
  return db.insert(scriptRevisions).values({ id: randomUUID(), scriptId, data, createdBy: userId, createdAt: new Date() });
}

async function trimRevisions(scriptId: string): Promise<void> {
  const old = await db.select({ id: scriptRevisions.id }).from(scriptRevisions)
    .where(eq(scriptRevisions.scriptId, scriptId))
    .orderBy(...NEWEST);
  const extra = old.slice(REVISIONS_KEPT).map((row) => row.id);
  if (extra.length) await db.delete(scriptRevisions).where(inArray(scriptRevisions.id, extra));
}

/** A server script is loaded at the start, so a change of a running one needs a new start */
function restartFor(...states: Array<{ type: string; enabled: boolean }>): boolean {
  const needed = env.ALLOW_SERVER_SCRIPTS && !env.PAGEPRESS_SAFE_MODE && states.some((s) => s.type === 'server' && s.enabled);
  if (needed) requestRestart();
  return needed;
}

export async function scriptsRoutes(fastify: FastifyInstance): Promise<void> {
  const write = { preHandler: [requireAuth, requirePermission('code.write')] };
  const body = { ...write, bodyLimit: CONTENT_LIMIT };

  fastify.get('/', write, async (request, reply) => {
    const rows = await db.select().from(scripts).orderBy(asc(scripts.sortOrder), asc(scripts.createdAt), asc(scripts.id));
    const last = new Map<string, ScriptError>();
    for (const error of await db.select().from(scriptErrors).orderBy(desc(scriptErrors.createdAt))) {
      if (!last.has(error.scriptId)) last.set(error.scriptId, errorOf(error));
    }
    const data: ScriptList = {
      scripts: rows.map((row) => toScript(request, row, last.get(row.id) ?? null)),
      pageCode: await pageCode(),
      serverAllowed: env.ALLOW_SERVER_SCRIPTS,
      safeMode: env.PAGEPRESS_SAFE_MODE,
      testing: testCookieIds(request),
    };
    return reply.send({ success: true, data });
  });

  fastify.get('/:id', write, async (request, reply) => {
    const row = await findScript(request);
    const errors = (await db.select().from(scriptErrors).where(eq(scriptErrors.scriptId, row.id))
      .orderBy(desc(scriptErrors.createdAt))).map(errorOf);
    return reply.send({ success: true, data: { script: toScript(request, row, errors[0] ?? null), errors } });
  });

  fastify.post('/', body, async (request, reply) => {
    const input = scriptInputSchema.parse(request.body);
    if (input.type === 'server') {
      assertMayRunServerCode(request);
      compileScript(input.code);
    }
    const id = randomUUID();
    const [last] = await db.select({ order: max(scripts.sortOrder) }).from(scripts);
    await db.batch([
      db.insert(scripts).values({ ...input, id, sortOrder: (last?.order ?? -1) + 1, updatedBy: request.user!.id }),
      revisionOf(id, input, request.user!.id),
    ]);
    await audit(request, 'script.create', { type: 'script', id, name: input.name }, { type: input.type, enabled: input.enabled });
    return reply.status(201).send({ success: true, data: { id, restarting: restartFor(input) } });
  });

  fastify.put('/:id', body, async (request, reply) => {
    const row = await findScript(request);
    const input = scriptInputSchema.parse(request.body);
    if (row.type === 'server' || input.type === 'server') {
      assertMayRunServerCode(request);
      if (input.type === 'server') compileScript(input.code);
    }
    await db.batch([
      db.update(scripts).set({ ...input, updatedBy: request.user!.id, updatedAt: new Date() }).where(eq(scripts.id, row.id)),
      revisionOf(row.id, input, request.user!.id),
      // The errors were those of the old code
      db.delete(scriptErrors).where(eq(scriptErrors.scriptId, row.id)),
    ]);
    await trimRevisions(row.id);
    await audit(request, 'script.update', { type: 'script', id: row.id, name: input.name }, { type: input.type, enabled: input.enabled });
    return reply.send({ success: true, data: { id: row.id, restarting: restartFor(row, input) } });
  });

  fastify.put('/:id/enabled', write, async (request, reply) => {
    const row = await findScript(request);
    const { enabled } = enabledSchema.parse(request.body);
    if (row.type === 'server') {
      // Switching off stays possible when server scripts are no longer allowed
      if (enabled) {
        assertMayRunServerCode(request);
        compileScript(row.code);
      } else if (!isSuperAdmin(request)) {
        throw forbidden('Only super admins can manage server scripts');
      }
    }
    if (enabled !== row.enabled) {
      await db.batch([
        db.update(scripts).set({ enabled, updatedBy: request.user!.id, updatedAt: new Date() }).where(eq(scripts.id, row.id)),
        revisionOf(row.id, { ...inputOf(row), enabled }, request.user!.id),
      ]);
      await trimRevisions(row.id);
      await audit(request, enabled ? 'script.enable' : 'script.disable', { type: 'script', id: row.id, name: row.name });
    }
    const restarting = enabled !== row.enabled && restartFor({ type: row.type, enabled: true });
    return reply.send({ success: true, data: { id: row.id, restarting } });
  });

  fastify.put('/order', write, async (request, reply) => {
    const { ids } = orderSchema.parse(request.body);
    const known = new Set((await db.select({ id: scripts.id }).from(scripts)).map((row) => row.id));
    if (ids.length !== known.size || new Set(ids).size !== ids.length || ids.some((id) => !known.has(id))) {
      throw badRequest('The list of scripts changed. Load it again');
    }
    const [first, ...rest] = ids.map((id, sortOrder) => db.update(scripts).set({ sortOrder }).where(eq(scripts.id, id)));
    await db.batch([first!, ...rest]);
    await audit(request, 'script.reorder', { type: 'script' });
    return reply.send({ success: true, data: { ids } });
  });

  fastify.delete('/:id', write, async (request, reply) => {
    const row = await findScript(request);
    if (row.type === 'server' && !isSuperAdmin(request)) throw forbidden('Only super admins can manage server scripts');
    await db.delete(scripts).where(eq(scripts.id, row.id));
    await audit(request, 'script.delete', { type: 'script', id: row.id, name: row.name });
    return reply.send({ success: true, data: { restarting: restartFor(row) } });
  });

  fastify.get('/:id/revisions', write, async (request, reply) => {
    const row = await findScript(request);
    if (row.type === 'server' && !isSuperAdmin(request)) throw forbidden('Only super admins can manage server scripts');
    const found = await db
      .select({ id: scriptRevisions.id, createdAt: scriptRevisions.createdAt, data: scriptRevisions.data, author: users.username })
      .from(scriptRevisions)
      .leftJoin(users, eq(users.id, scriptRevisions.createdBy))
      .where(eq(scriptRevisions.scriptId, row.id))
      .orderBy(...NEWEST);
    const revisions: ScriptRevision[] = found.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }))
      // A server state in the history of a script that became a browser script stays private
      .filter((r) => r.data.type !== 'server' || isSuperAdmin(request));
    return reply.send({ success: true, data: { revisions } });
  });

  /** Runs a switched-off script in the browser of this user only, through a cookie */
  fastify.post('/:id/test', write, async (request, reply) => {
    const row = await findScript(request);
    const { active } = testSchema.parse(request.body);
    if (row.type === 'server') throw badRequest('Server scripts cannot be tried for one person');
    const ids = new Set(testCookieIds(request));
    if (active) ids.add(row.id);
    else ids.delete(row.id);
    const options = { path: '/', httpOnly: true, sameSite: 'strict' as const, secure: request.protocol === 'https' };
    if (ids.size) reply.setCookie(SCRIPT_TEST_COOKIE, [...ids].join('.'), options);
    else reply.clearCookie(SCRIPT_TEST_COOKIE, options);
    await audit(request, active ? 'script.test_start' : 'script.test_stop', { type: 'script', id: row.id, name: row.name });
    return reply.send({ success: true, data: { testing: [...ids] } });
  });

  fastify.delete('/:id/errors', write, async (request, reply) => {
    const row = await findScript(request);
    await db.delete(scriptErrors).where(eq(scriptErrors.scriptId, row.id));
    await audit(request, 'script.errors_clear', { type: 'script', id: row.id, name: row.name });
    return reply.send({ success: true, data: {} });
  });
}
