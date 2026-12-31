// Managing plugins. Super admins only: a plugin runs with the full rights of the server

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { audit } from '../lib/activity-log.js';
import { badRequest, notFound } from '../lib/errors.js';
import { ARCHIVE_LIMITS } from '../lib/plugins/archive.js';
import {
  activatePlugin, deactivatePlugin, inspectPlugin, installPlugin, listPlugins, pluginData, pluginSystem, removePlugin, updatePlugin,
  type PluginSource,
} from '../lib/plugins/lifecycle.js';
import { getLoaded, readSettings, writeSettings } from '../lib/plugins/runtime.js';
import { adminPlugins } from '../lib/plugins/admin-assets.js';
import { settingsControls } from '../lib/plugins/settings-form.js';
import { hooks } from '../lib/hooks.js';
import { requireAuth, requireSuperAdmin } from '../middleware/auth.js';

const idParams = z.object({ id: z.string() });
/** The person has read that a plugin has full rights */
const accept = z.literal(true, { error: 'Set acceptFullAccess to true after reading the notice: a plugin has full access to the server' });
const npmSchema = z.strictObject({ name: z.string().max(214), version: z.string().max(64).optional(), acceptFullAccess: accept });
const activateSchema = z.strictObject({});
const removeSchema = z.strictObject({ deleteData: z.boolean() });

/**
 * A ZIP upload (with `?acceptFullAccess=true`), or a package name as JSON. Looking into an archive
 * runs nothing of it, so it needs no acceptance
 */
async function sourceOf(request: FastifyRequest, inspecting = false): Promise<PluginSource> {
  if (!request.isMultipart()) {
    const { name, version } = (inspecting ? npmSchema.omit({ acceptFullAccess: true }) : npmSchema).parse(request.body);
    return { type: 'npm', name, ...(version ? { version } : {}) };
  }
  if (!inspecting) {
    z.strictObject({ acceptFullAccess: z.literal('true', { error: 'Add ?acceptFullAccess=true: a plugin has full access to the server' }) })
      .parse(request.query);
  }
  const file = await request.file({ limits: { fileSize: ARCHIVE_LIMITS.upload } });
  if (!file) throw badRequest('Send a ZIP file');
  return { type: 'zip', data: await file.toBuffer() };
}

export async function pluginsRoutes(fastify: FastifyInstance): Promise<void> {
  const superAdmin = { preHandler: [requireAuth, requireSuperAdmin] };

  fastify.get('/', superAdmin, async () => ({ success: true, data: { plugins: await listPlugins(), ...pluginSystem() } }));

  /** What the admin loads of the running plugins. For everybody who is logged in */
  fastify.get('/admin', { preHandler: [requireAuth] }, async () => ({ success: true, data: { plugins: adminPlugins() } }));

  /** The hook overview of developer mode */
  fastify.get('/hooks', superAdmin, async () => ({ success: true, data: { hooks: hooks.overview() } }));

  fastify.post('/inspect', superAdmin, async (request) => {
    const source = await sourceOf(request, true);
    const plugin = await inspectPlugin(source);
    await audit(request, 'plugin.inspect', { type: 'plugin', id: plugin.id, name: plugin.name }, { version: plugin.version, source: source.type });
    return { success: true, data: { plugin } };
  });

  fastify.post('/', superAdmin, async (request, reply) => {
    const source = await sourceOf(request);
    const manifest = await installPlugin(source);
    await audit(request, 'plugin.install', { type: 'plugin', id: manifest.id, name: manifest.name }, { version: manifest.version, source: source.type });
    return reply.status(201).send({ success: true, data: { plugin: manifest } });
  });

  fastify.post('/:id/update', superAdmin, async (request) => {
    const { id } = idParams.parse(request.params);
    const source = await sourceOf(request);
    const manifest = await updatePlugin(id, source);
    await audit(request, 'plugin.update', { type: 'plugin', id, name: manifest.name }, { version: manifest.version, source: source.type });
    return { success: true, data: { plugin: manifest } };
  });

  fastify.post('/:id/activate', superAdmin, async (request) => {
    const { id } = idParams.parse(request.params);
    activateSchema.parse(request.body ?? {});
    const manifest = await activatePlugin(id);
    await audit(request, 'plugin.activate', { type: 'plugin', id, name: manifest.name });
    return { success: true, data: { restarting: true } };
  });

  fastify.post('/:id/deactivate', superAdmin, async (request) => {
    const { id } = idParams.parse(request.params);
    activateSchema.parse(request.body ?? {});
    await deactivatePlugin(id);
    await audit(request, 'plugin.deactivate', { type: 'plugin', id, name: id });
    return { success: true, data: { restarting: true } };
  });

  /** What "remove with data" would delete, for the question before */
  fastify.get('/:id/data', superAdmin, async (request) => {
    const { id } = idParams.parse(request.params);
    return { success: true, data: await pluginData(id) };
  });

  fastify.delete('/:id', superAdmin, async (request) => {
    const { id } = idParams.parse(request.params);
    const { deleteData } = removeSchema.parse(request.body);
    await removePlugin(id, deleteData);
    await audit(request, 'plugin.remove', { type: 'plugin', id, name: id }, { deleteData });
    return { success: true, data: { message: 'Plugin removed' } };
  });

  fastify.get('/:id/settings', superAdmin, async (request) => {
    const { id } = idParams.parse(request.params);
    const entry = getLoaded(id);
    if (!entry) throw notFound('This plugin is not running');
    let settings = await readSettings(id);
    try {
      if (entry.settingsSchema) settings = entry.settingsSchema.parse(settings) as Record<string, unknown>;
    } catch {
      // Stored values that no longer fit are shown as they are, so that they can be corrected
    }
    return { success: true, data: { settings, controls: settingsControls(entry.settingsSchema) } };
  });

  fastify.put('/:id/settings', superAdmin, async (request) => {
    const { id } = idParams.parse(request.params);
    const entry = getLoaded(id);
    if (!entry) throw notFound('This plugin is not running');
    if (!entry.settingsSchema) throw badRequest('This plugin has no settings');
    const values = z.record(z.string(), z.unknown()).parse(request.body);
    const settings = await writeSettings(id, values, entry.settingsSchema);
    // The values can be secrets of another service, so only their names are logged
    await audit(request, 'plugin.settings', { type: 'plugin', id, name: id }, { keys: Object.keys(values) });
    return { success: true, data: { settings } };
  });
}
