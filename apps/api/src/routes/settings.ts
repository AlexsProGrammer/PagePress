// PagePress v0.0.37 - 2026-12-30
// Site settings routes, validated with the shared schema

import { isDeepStrictEqual } from 'util';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  CODE_SETTINGS, DEFAULT_SETTINGS, settingsShape, updateSettingsSchema, type SettingsKey, type SettingsUpdate,
} from '@pagepress/types';
import { requireAuth, requirePermission, requireSuperAdmin } from '../middleware/auth.js';
import { badRequest } from '../lib/errors.js';
import { assertPermissions, type Actor } from '../lib/permissions.js';
import { audit } from '../lib/activity-log.js';
import { currentBackupPaths } from '../lib/backup.js';
import { planReset, resetScopeSchema, runReset, RESET_TEXT, type ResetScope } from '../lib/reset.js';
import { syncAddresses } from '../lib/page-paths.js';
import {
  canBeHomepage, getAllSettings, getSettings, resetSetting, saveSettings,
} from '../lib/settings-service.js';

/** Readable without logging in: what the public site shows anyway */
const PUBLIC_KEYS = [
  'siteTitle', 'siteDescription', 'siteUrl', 'language', 'logoUrl', 'faviconUrl', 'socialImageUrl', 'socialLinks',
] as const;

function parseScope(params: unknown): ResetScope {
  return resetScopeSchema.parse((params as { scope: string }).scope);
}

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
  await audit(request, action, { type: 'settings', name: keys.join(', ') }, { keys });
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
   * GET /settings/reset/:scope - What a reset would delete, with the numbers. Changes nothing (super admin only)
   */
  fastify.get('/reset/:scope', { preHandler: [requireAuth, requireSuperAdmin] }, async (request, reply) => {
    const scope = parseScope(request.params);
    const plan = await planReset(scope, request.user!.id, currentBackupPaths());
    const { siteTitle } = await getAllSettings();

    return reply.send({
      success: true,
      data: { scope, ...RESET_TEXT[scope], items: plan.items, siteTitle, backupFolder: 'backups' },
    });
  });

  /**
   * POST /settings/reset/:scope - Back up, then reset. The body repeats the site name to confirm (super admin only)
   */
  fastify.post('/reset/:scope', { preHandler: [requireAuth, requireSuperAdmin] }, async (request, reply) => {
    const scope = parseScope(request.params);
    const { confirm } = z.strictObject({ confirm: z.string() }).parse(request.body);
    const { siteTitle } = await getAllSettings();
    if (confirm.trim() !== siteTitle.trim()) {
      const message = 'Type the site name exactly as it is shown to confirm';
      throw badRequest(message, { confirm: [message] });
    }

    const outcome = await runReset(scope, request.user!.id, currentBackupPaths());
    await audit(request, `reset.${scope}`, { type: 'reset', name: scope }, {
      items: outcome.items,
      files: outcome.files,
      backup: outcome.backup.name,
    });

    return reply.send({
      success: true,
      data: {
        scope,
        message: `${RESET_TEXT[scope].title} done`,
        items: outcome.items,
        files: outcome.files,
        backup: { name: outcome.backup.name, path: `backups/${outcome.backup.name}` },
      },
    });
  });
}

