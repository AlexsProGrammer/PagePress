// What a super admin does with plugins: install, activate, deactivate, update, remove. Anything that
// loads or unloads code is stored first and happens at the restart

import * as fs from 'fs';
import * as fsp from 'fs/promises';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { and, eq, like } from 'drizzle-orm';
import semver from 'semver';
import { getClient, db } from '../db.js';
import { jobs, pluginMigrations, plugins, type PluginRow } from '../schema.js';
import { env } from '../env.js';
import { badRequest, conflict, forbidden, notFound } from '../errors.js';
import { APP_VERSION } from '../version.js';
import { ensurePluginsDir, pluginDir, previousDir, stagingDir, PLUGIN_ID } from './paths.js';
import { readManifest, ManifestError, type Manifest } from './manifest.js';
import { unmetRequirement } from './order.js';
import { pluginRoot, untargz, unzip } from './archive.js';
import { fetchPackage } from './npm.js';
import { pluginPermissionGroups } from './permission-registry.js';
import { INSTALLED, listTables } from './loader.js';
import { pluginDetails, readChangelog } from './details.js';
import { assetUrl } from './admin-assets.js';
import { hooks } from '../hooks.js';
import { createContext, getLoaded, importPlugin, pluginLogger, safeMode, step, unload } from './runtime.js';

export type PluginSource =
  | { type: 'zip'; data: Buffer }
  | { type: 'npm'; name: string; version?: string };

export const FULL_ACCESS_NOTICE =
  'A plugin runs inside the server with full rights: it can read and change all data, files and accounts. '
  + 'The permissions it lists are information only, not a limit. Install plugins only from people you trust.';

let restartHandler: (() => void) | null = null;
let restarting = false;
let busy = false;

/** Set by the server process. Without one (tests), nothing restarts */
export function onRestartRequest(handler: () => void): void {
  restartHandler = handler;
  restarting = false;
}

export function requestRestart(): void {
  if (!restartHandler) return;
  restarting = true;
  restartHandler();
}

/** One change at a time, and none while the server is about to restart */
async function exclusive<T>(run: () => Promise<T>): Promise<T> {
  if (busy || restarting) throw conflict('Another plugin change is running, or the server is restarting. Try again in a few seconds');
  busy = true;
  try {
    return await run();
  } finally {
    busy = false;
  }
}

function assertUnlocked(): void {
  if (env.PLUGINS_LOCKED) throw forbidden('Installing and updating plugins is locked on this server (PLUGINS_LOCKED)');
}

const installed = (id: string) => PLUGIN_ID.test(id) && fs.existsSync(path.join(pluginDir(id), 'plugin.json'));

async function row(id: string): Promise<PluginRow> {
  const [found] = installed(id) ? await db.select().from(plugins).where(eq(plugins.id, id)) : [];
  if (!found) throw notFound('This plugin is not installed');
  return found;
}

function manifestOf(id: string): Manifest | null {
  try {
    return readManifest(pluginDir(id));
  } catch {
    return null;
  }
}

/** The manifests of the plugins that are active */
async function activeManifests(): Promise<Map<string, Manifest>> {
  const rows = await db.select().from(plugins).where(eq(plugins.status, 'active'));
  return new Map(rows.flatMap((r) => {
    const manifest = installed(r.id) ? manifestOf(r.id) : null;
    return manifest ? [[r.id, manifest] as const] : [];
  }));
}

async function dependentsOf(id: string): Promise<Manifest[]> {
  return [...(await activeManifests()).values()].filter((m) => m.requires.plugins?.[id] !== undefined);
}

/** What a running plugin really registered */
function registeredBy(id: string) {
  const entry = getLoaded(id);
  if (!entry) return null;
  return {
    blocks: entry.blocks,
    routes: entry.routes.map((route) => `${route.method} ${route.path}`),
    hooks: hooks.overview().filter((hook) => hook.handlers.some((handler) => handler.owner === id)).map((hook) => hook.name),
    permissions: pluginPermissionGroups().filter((group) => group.permissions.some((p) => p.name.startsWith(`${id}.`)))
      .flatMap((group) => group.permissions.map((p) => p.name)),
  };
}

export async function listPlugins() {
  const rows = await db.select().from(plugins);
  return rows.filter((r) => installed(r.id)).map((r) => {
    const manifest = manifestOf(r.id);
    const details = manifest ? pluginDetails(pluginDir(r.id), manifest) : null;
    return {
      id: r.id,
      name: details?.name ?? r.id,
      icon: details?.icon ?? null,
      version: r.version,
      description: details?.description ?? '',
      requires: details?.requires ?? {},
      permissions: details?.permissions ?? [],
      provides: details?.provides ?? { blocks: [], adminPages: [], hooks: [], tables: [] },
      registered: registeredBy(r.id),
      changelog: readChangelog(pluginDir(r.id)),
      hasSettings: getLoaded(r.id)?.settingsSchema !== undefined,
      hasAdmin: assetUrl(r.id, 'admin.js') !== null,
      status: r.status,
      error: r.error,
      loaded: getLoaded(r.id) !== undefined,
      restartPending: r.status === 'active' && r.pending !== null,
      installedAt: r.installedAt,
    };
  });
}

/** What an archive or package brings, without installing it. For the question before */
export function inspectPlugin(source: PluginSource) {
  return exclusive(async () => {
    assertUnlocked();
    return withUnpacked(source, async (folder, manifest) => {
      const [current] = installed(manifest.id) ? await db.select().from(plugins).where(eq(plugins.id, manifest.id)) : [];
      return {
        id: manifest.id,
        ...pluginDetails(folder, manifest),
        changelog: readChangelog(folder),
        installedVersion: current?.version ?? null,
      };
    });
  });
}

export function pluginSystem() {
  return { locked: env.PLUGINS_LOCKED, safeMode: safeMode(), notice: FULL_ACCESS_NOTICE };
}

/** Unpack into a staging folder, check it, and hand it to `use`. The staging folder is removed afterwards */
async function withUnpacked<T>(source: PluginSource, use: (folder: string, manifest: Manifest) => Promise<T>): Promise<T> {
  ensurePluginsDir();
  const staging = path.join(stagingDir(), randomUUID());
  await fsp.mkdir(staging, { recursive: true });
  try {
    if (source.type === 'zip') await unzip(source.data, staging);
    else await untargz(await fetchPackage(source.name, source.version), staging);
    const folder = await pluginRoot(staging);
    let manifest: Manifest;
    try {
      manifest = readManifest(folder);
    } catch (error) {
      if (error instanceof ManifestError) throw badRequest(error.message);
      throw error;
    }
    return await use(folder, manifest);
  } finally {
    await fsp.rm(staging, { recursive: true, force: true });
  }
}

export function installPlugin(source: PluginSource) {
  return exclusive(async () => {
    assertUnlocked();
    return withUnpacked(source, async (folder, manifest) => {
      if (installed(manifest.id)) throw conflict(`"${manifest.id}" is already installed. Use update instead`);
      await fsp.rm(pluginDir(manifest.id), { recursive: true, force: true });
      await fsp.rename(folder, pluginDir(manifest.id));
      // Data kept from an earlier installation, settings and migration history, is taken over
      await db.insert(plugins).values({ id: manifest.id, version: manifest.version })
        .onConflictDoUpdate({ target: plugins.id, set: { version: manifest.version, status: 'inactive', error: null, pending: null } });
      return manifest;
    });
  });
}

export function activatePlugin(id: string) {
  return exclusive(async () => {
    const found = await row(id);
    if (found.status === 'active') throw conflict('This plugin is already active');
    const manifest = manifestOf(id);
    if (!manifest) throw badRequest('plugin.json of this plugin is missing or not valid');
    const unmet = unmetRequirement(manifest, APP_VERSION, await activeManifests());
    if (unmet) throw badRequest(unmet);

    // An update made while it was inactive is finished now
    const from = found.pending?.from;
    await db.update(plugins).set({ status: 'active', error: null, pending: { op: 'activate', ...(from ? { from } : {}) } }).where(eq(plugins.id, id));
    requestRestart();
    return manifest;
  });
}

export function deactivatePlugin(id: string) {
  return exclusive(async () => {
    await row(id);
    const needed = await dependentsOf(id);
    if (needed.length) throw conflict(`Deactivate first: ${needed.map((m) => `"${m.name}"`).join(', ')} needs this plugin`);

    const entry = getLoaded(id);
    if (entry) {
      try {
        await step('deactivate', () => entry.module.deactivate?.(entry.context));
      } catch (error) {
        pluginLogger().warn(`[${id}] deactivate failed: ${String(error)}`);
      }
      unload(id);
    }
    await db.update(plugins).set({ status: 'inactive', error: null, pending: null }).where(eq(plugins.id, id));
    requestRestart();
  });
}

export function updatePlugin(id: string, source: PluginSource) {
  return exclusive(async () => {
    assertUnlocked();
    const found = await row(id);
    if (found.status === 'active' && found.pending) throw conflict('This plugin waits for a restart');

    return withUnpacked(source, async (folder, manifest) => {
      if (manifest.id !== id) throw badRequest(`This is the plugin "${manifest.id}", not "${id}"`);
      if (!semver.gt(manifest.version, found.version)) throw badRequest(`Version ${manifest.version} is not newer than ${found.version}`);
      for (const dependent of await dependentsOf(id)) {
        const range = dependent.requires.plugins![id]!;
        if (!semver.satisfies(manifest.version, range)) throw conflict(`"${dependent.name}" needs version ${range} of this plugin`);
      }
      const active = found.status === 'active';
      if (active) {
        const unmet = unmetRequirement(manifest, APP_VERSION, await activeManifests());
        if (unmet) throw badRequest(unmet);
      }

      await fsp.mkdir(path.dirname(previousDir(id)), { recursive: true });
      await fsp.rm(previousDir(id), { recursive: true, force: true });
      await fsp.rename(pluginDir(id), previousDir(id));
      await fsp.rename(folder, pluginDir(id));
      // An inactive plugin is updated the next time it is activated, when its new migrations run
      const from = found.pending?.from ?? found.version;
      await db.update(plugins).set({
        version: manifest.version,
        error: null,
        status: active ? 'active' : 'inactive',
        pending: active ? { op: 'update', from: found.version } : { op: 'activate', from },
      }).where(eq(plugins.id, id));
      if (active) requestRestart();
      else await fsp.rm(previousDir(id), { recursive: true, force: true });
      return manifest;
    });
  });
}

/** What removing a plugin together with its data would delete */
export async function pluginData(id: string) {
  const found = await row(id);
  const tables = (await listTables()).filter((name) => name.startsWith(`plg_${id}_`));
  return { tables, hasSettings: found.settings !== null };
}

export function removePlugin(id: string, deleteData: boolean) {
  return exclusive(async () => {
    const found = await row(id);
    if (found.status === 'active') throw conflict('Deactivate the plugin first');

    // Code only runs for a plugin that has run before and is not broken: removing must be safe
    const [ran] = await db.select().from(pluginMigrations)
      .where(and(eq(pluginMigrations.pluginId, id), eq(pluginMigrations.name, INSTALLED)));
    if (!safeMode() && ran && found.status !== 'error') {
      try {
        const module = await importPlugin(id);
        const manifest = manifestOf(id);
        if (manifest && module.uninstall) {
          const { context } = createContext(manifest, module);
          await step('uninstall', () => module.uninstall!(context, { deleteData }));
        }
      } catch (error) {
        // A plugin that is broken must still be removable
        pluginLogger().warn(`[${id}] uninstall failed: ${String(error)}`);
      }
      unload(id);
    }

    if (deleteData) {
      const { tables } = await pluginData(id);
      // Names cannot be parameters. They come from the database itself and have the prefix of the plugin
      await getClient().migrate(tables.map((name) => `DROP TABLE IF EXISTS "${name.replaceAll('"', '""')}"`));
      await db.batch([
        db.delete(pluginMigrations).where(eq(pluginMigrations.pluginId, id)),
        db.delete(jobs).where(like(jobs.type, `plugin:${id}:%`)),
        db.delete(plugins).where(eq(plugins.id, id)),
      ]);
    } else {
      await db.update(plugins).set({ status: 'inactive', error: null, pending: null }).where(eq(plugins.id, id));
    }
    await fsp.rm(pluginDir(id), { recursive: true, force: true });
    await fsp.rm(previousDir(id), { recursive: true, force: true });
  });
}
