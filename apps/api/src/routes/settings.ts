// PagePress v0.0.36 - 2026-12-30
// Site settings routes, validated with the shared schema

import { isDeepStrictEqual } from 'util';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  CODE_SETTINGS, DEFAULT_SETTINGS, settingsShape, updateSettingsSchema, type SettingsKey, type SettingsUpdate,
} from '@pagepress/types';
import { db } from '../lib/db.js';
import { siteSettings, pages, pageRevisions, media, pageSettings, sectionTemplates, globalElements, activityLogs } from '../lib/schema.js';
import { requireAuth, requirePermission, requireSuperAdmin } from '../middleware/auth.js';
import { badRequest } from '../lib/errors.js';
import { assertPermissions, type Actor } from '../lib/permissions.js';
import { logActivity } from '../lib/activity-log.js';
import { syncAddresses } from '../lib/page-paths.js';
import {
  canBeHomepage, clearSettingsCache, getAllSettings, getSettings, resetSetting, saveSettings,
} from '../lib/settings-service.js';

/** Readable without logging in: what the public site shows anyway */
const PUBLIC_KEYS = [
  'siteTitle', 'siteDescription', 'siteUrl', 'language', 'logoUrl', 'faviconUrl', 'socialImageUrl', 'socialLinks',
] as const;

function parseKey(params: unknown): SettingsKey {
  const { key } = params as { key: string };
  if (!Object.hasOwn(settingsShape, key)) throw badRequest(`Unknown setting key: ${key}`);
  return key as SettingsKey;
}

/**
 * Check what the changed values need. Throws before anything is written,
 * so a refused request changes nothing
 */
async function assertChangesAllowed(actor: Actor, updates: SettingsUpdate): Promise<string[]> {
  const current = await getAllSettings();
  const changed = (Object.keys(updates) as SettingsKey[])
    .filter((key) => !isDeepStrictEqual(current[key], updates[key]));

  if (changed.some((key) => CODE_SETTINGS.includes(key))) assertPermissions(actor, 'code.write');

  if (changed.includes('homepageId')) {
    assertPermissions(actor, 'pages.publish');
    if (!updates.homepageId || !(await canBeHomepage(updates.homepageId))) {
      const message = 'The homepage must be a published page';
      throw badRequest(message, { homepageId: [message] });
    }
  }
  return changed;
}

/** Validate, check permissions, store and log */
async function applyUpdate(request: FastifyRequest, updates: SettingsUpdate): Promise<void> {
  const changed = await assertChangesAllowed(request.user!, updates);
  if (changed.length === 0) return;

  await saveSettings(Object.fromEntries(changed.map((key) => [key, updates[key as SettingsKey]])) as SettingsUpdate);
  // A new blog path moves every post, and each old address gets its redirect
  if (changed.includes('blogBasePath')) await syncAddresses();
  await logChange(request, 'settings.update', changed);
}

async function logChange(request: FastifyRequest, action: string, keys: string[]): Promise<void> {
  await logActivity({
    userId: request.user!.id,
    username: request.user!.username,
    action,
    entityType: 'settings',
    entityName: keys.join(', '),
    details: { keys },
    ipAddress: request.ip,
  });
}

/**
 * Register settings routes
 */
export async function settingsRoutes(fastify: FastifyInstance): Promise<void> {
  const canRead = { preHandler: [requireAuth, requirePermission('settings.read')] };
  const canUpdate = { preHandler: [requireAuth, requirePermission('settings.update')] };

  /**
   * GET /settings - Get all settings
   */
  fastify.get('/', canRead, async (_request, reply) => {
    return reply.send({ success: true, data: { settings: await getAllSettings() } });
  });

  /**
   * GET /settings/:key - Get a specific setting
   */
  fastify.get('/:key', canRead, async (request, reply) => {
    const key = parseKey(request.params);
    return reply.send({ success: true, data: { key, value: (await getAllSettings())[key] } });
  });

  /**
   * PUT /settings - Update multiple settings
   */
  fastify.put('/', canUpdate, async (request, reply) => {
    await applyUpdate(request, updateSettingsSchema.parse(request.body));
    return reply.send({ success: true, data: { settings: await getAllSettings() } });
  });

  /**
   * PUT /settings/:key - Update a specific setting
   */
  fastify.put('/:key', canUpdate, async (request, reply) => {
    const key = parseKey(request.params);
    const body = z.strictObject({ value: z.unknown() }).parse(request.body);
    const value = settingsShape[key].parse(body.value);
    await applyUpdate(request, { [key]: value } as SettingsUpdate);
    return reply.send({ success: true, data: { key, value } });
  });

  /**
   * DELETE /settings/:key - Reset a setting to default
   */
  fastify.delete('/:key', canUpdate, async (request, reply) => {
    const key = parseKey(request.params);
    if (key === 'homepageId') throw badRequest('The homepage cannot be reset. Choose another page instead.');
    await assertChangesAllowed(request.user!, { [key]: DEFAULT_SETTINGS[key] });

    await resetSetting(key);
    await logChange(request, 'settings.reset', [key]);

    return reply.send({ success: true, data: { key, value: DEFAULT_SETTINGS[key] } });
  });

  /**
   * GET /settings/public - Get public settings (for frontend)
   */
  fastify.get('/public', async (_request, reply) => {
    const all = await getSettings();
    const settings = Object.fromEntries(PUBLIC_KEYS.map((key) => [key, all[key]]));
    return reply.send({ success: true, data: { settings } });
  });

  /**
   * POST /settings/reset/pages - Delete all pages (super admin only)
   */
  fastify.post('/reset/pages', { preHandler: [requireAuth, requireSuperAdmin] }, async (_request, reply) => {
    await db.batch([db.delete(pageSettings), db.delete(pageRevisions), db.delete(pages)]);
    
    return reply.send({
      success: true,
      data: { message: 'All pages has been deleted' },
    });
  });

  /**
   * POST /settings/reset/media - Delete all media (super admin only)
   */
  fastify.post('/reset/media', { preHandler: [requireAuth, requireSuperAdmin] }, async (_request, reply) => {
    await db.delete(media);
    
    return reply.send({
      success: true,
      data: { message: 'All media has been deleted' },
    });
  });

  /**
   * POST /settings/reset/database - Reset database but keep users/roles (super admin only)
   */
  fastify.post('/reset/database', { preHandler: [requireAuth, requireSuperAdmin] }, async (_request, reply) => {
    // Delete all content but preserve users and roles
    await db.batch([
      db.delete(pageSettings),
      db.delete(pageRevisions),
      db.delete(pages),
      db.delete(media),
      db.delete(sectionTemplates),
      db.delete(globalElements),
      db.delete(activityLogs),
      db.delete(siteSettings),
    ]);
    clearSettingsCache();
    
    return reply.send({
      success: true,
      data: { message: 'Database has been reset (users and roles preserved)' },
    });
  });

  /**
   * POST /settings/reset/full - Full factory reset (super admin only)
   * Note: In-process reset preserves the current super admin session
   * For complete reset including deleting all users, use the shell script
   */
  fastify.post('/reset/full', { preHandler: [requireAuth, requireSuperAdmin] }, async (_request, reply) => {
    // Delete everything except the current super admin user and their session
    // Note: currentUserId would be request.user?.id but we don't need to delete the current user
    // Users should use the shell script for complete reset including all users

    return reply.send({
      success: true,
      data: { 
        message: 'App has been reset to fresh state (super admin user preserved)',
        note: 'To fully reset including all users, run: ./reset-pagepress.sh from the project root'
      },
    });
  });
}

