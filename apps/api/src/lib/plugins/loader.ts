// Starts the active plugins before the server listens. Work that waits (activating, updating) is done
// here: backup, migrations, the plugin's own function. A failure marks it for recovery.ts and a restart

import * as fs from 'fs';
import * as fsp from 'fs/promises';
import * as path from 'path';
import { and, eq } from 'drizzle-orm';
import { createBackup, currentBackupPaths } from '../backup.js';
import { db, getClient } from '../db.js';
import { pluginMigrations, plugins, type PluginRow } from '../schema.js';
import { logActivity } from '../activity-log.js';
import { APP_VERSION } from '../version.js';
import { ensurePluginsDir, failureFile, pluginDir, pluginsDir, previousDir, PLUGIN_ID } from './paths.js';
import { readManifest, type Manifest } from './manifest.js';
import { loadOrder } from './order.js';
import { clearMarker, readFailure, writeMarker } from './recovery.js';
import { createContext, importPlugin, loadedIds, pluginLogger, safeMode, startPlugin, step, unload } from './runtime.js';

export interface LoadResult {
  /** A plugin failed in the middle of an operation: restart, so that the backup is restored */
  restart: boolean;
}

/** The entry in the migration history that says `install` has run. No file has this name */
export const INSTALLED = '@installed';

async function setState(id: string, values: Partial<PluginRow>): Promise<void> {
  await db.update(plugins).set(values).where(eq(plugins.id, id));
}

/** Folders that were copied into data/plugins by hand appear as inactive plugins */
async function discover(): Promise<void> {
  const known = new Set((await db.select({ id: plugins.id }).from(plugins)).map((row) => row.id));
  for (const entry of await fsp.readdir(pluginsDir(), { withFileTypes: true })) {
    // `pagepress plugin dev` links the folder of the developer into data/plugins
    const isFolder = entry.isDirectory() || (entry.isSymbolicLink() && fs.existsSync(path.join(pluginsDir(), entry.name, 'plugin.json')));
    if (!isFolder || !PLUGIN_ID.test(entry.name) || known.has(entry.name)) continue;
    try {
      const manifest = readManifest(pluginDir(entry.name));
      if (manifest.id !== entry.name) throw new Error(`the folder must be named "${manifest.id}"`);
      await db.insert(plugins).values({ id: manifest.id, version: manifest.version });
    } catch (error) {
      pluginLogger().warn(`data/plugins/${entry.name} is not a plugin: ${String(error)}`);
    }
  }
}

/** Write down what recovery.ts did before the database was opened */
async function applyFailure(): Promise<void> {
  const failure = readFailure();
  if (!failure) return;

  const { id, op, from, error } = failure;
  if (op === 'update' && from) {
    await setState(id, { version: from, pending: null, error: `The update failed and version ${from} was restored: ${error}` });
  } else {
    await setState(id, { status: 'error', pending: null, error });
  }
  await logActivity({ userId: null, username: 'system', action: 'plugin.failed', entityType: 'plugin', entityId: id, entityName: id, details: { error } });
  fs.rmSync(failureFile(), { force: true });
}

/** The tables of a plugin, and of every other table */
export async function listTables(): Promise<string[]> {
  const result = await getClient().execute(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`);
  return result.rows.map((row) => String(row.name));
}

/** Run the migration files of a plugin that have not run yet, each in one transaction */
export async function migratePlugin(id: string): Promise<void> {
  const dir = path.join(pluginDir(id), 'migrations');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => name.endsWith('.sql')).sort() : [];
  const done = new Set((await db.select().from(pluginMigrations).where(eq(pluginMigrations.pluginId, id))).map((row) => row.name));

  for (const name of files.filter((file) => !done.has(file))) {
    const before = new Set(await listTables());
    const script = fs.readFileSync(path.join(dir, name), 'utf8');
    try {
      await getClient().executeMultiple(`BEGIN IMMEDIATE;\n${script}\n;COMMIT;`);
    } catch (error) {
      await getClient().executeMultiple('ROLLBACK;').catch(() => undefined);
      throw new Error(`Migration ${name} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    const foreign = (await listTables()).filter((table) => !before.has(table) && !table.startsWith(`plg_${id}_`));
    if (foreign.length) throw new Error(`Migration ${name} created tables without the prefix plg_${id}_: ${foreign.join(', ')}`);
    await db.insert(pluginMigrations).values({ pluginId: id, name });
  }
}

/** Activating or updating: what only happens once. A backup first, so that a failure can be undone */
async function runPending(manifest: Manifest, row: PluginRow): Promise<boolean> {
  const { id } = manifest;
  const pending = row.pending!;
  const op = pending.op;
  /** Set when the code was replaced, also while the plugin was inactive */
  const from = pending.from;

  let backup: string;
  try {
    backup = (await createBackup(currentBackupPaths())).name;
  } catch (error) {
    throw new Error(`No backup could be made, so nothing was changed: ${String(error)}`);
  }
  const marker = { id, op, ...(from ? { from } : {}), backup };
  writeMarker(marker);

  try {
    await migratePlugin(id);
    const module = await importPlugin(id);
    const context = createContext(manifest, module).context;
    if (from) await step('update', () => module.update?.(context, from));
    if (op === 'activate') {
      // Nothing of a plugin runs before it is activated, so `install` runs at the first activation
      const [done] = await db.select().from(pluginMigrations)
        .where(and(eq(pluginMigrations.pluginId, id), eq(pluginMigrations.name, INSTALLED)));
      if (!done) {
        await step('install', () => module.install?.(context));
        await db.insert(pluginMigrations).values({ pluginId: id, name: INSTALLED });
      }
      await step('activate', () => module.activate?.(context));
    }
    unload(id);
    await startPlugin(manifest, module);
  } catch (error) {
    unload(id);
    writeMarker({ ...marker, error: error instanceof Error ? error.message : String(error) });
    return false;
  }

  await setState(id, { pending: null, error: null });
  fs.rmSync(previousDir(id), { recursive: true, force: true });
  clearMarker();
  return true;
}

export async function loadPlugins(appVersion: string = APP_VERSION): Promise<LoadResult> {
  for (const id of loadedIds()) unload(id);
  ensurePluginsDir();
  await applyFailure();
  await discover();
  if (safeMode()) {
    pluginLogger().warn('Safe mode: no plugin and no custom script is loaded');
    return { restart: false };
  }

  const active = new Map<string, PluginRow>();
  const manifests: Manifest[] = [];
  for (const row of await db.select().from(plugins).where(and(eq(plugins.status, 'active')))) {
    try {
      const manifest = readManifest(pluginDir(row.id));
      if (manifest.id !== row.id) throw new Error('plugin.json has another ID than the folder');
      manifests.push(manifest);
      active.set(row.id, row);
    } catch (error) {
      await setState(row.id, { status: 'error', error: String(error) });
    }
  }

  const { load, refused } = loadOrder(manifests, appVersion);
  for (const [id, reason] of refused) {
    pluginLogger().warn(`[${id}] not loaded: ${reason}`);
    await setState(id, { status: 'error', error: reason, pending: null });
  }

  const failed = new Set<string>();
  for (const manifest of load) {
    const { id } = manifest;
    const row = active.get(id)!;
    const missing = Object.keys(manifest.requires.plugins ?? {}).find((needed) => failed.has(needed));
    try {
      if (missing) throw new Error(`Needs "${missing}", which could not be started`);
      if (row.pending) {
        if (!await runPending(manifest, row)) return { restart: true };
      } else {
        writeMarker({ id });
        await startPlugin(manifest, await importPlugin(id));
        clearMarker();
        if (row.error && !row.error.startsWith('The update failed')) await setState(id, { error: null });
      }
    } catch (error) {
      clearMarker();
      failed.add(id);
      const reason = error instanceof Error ? error.message : String(error);
      pluginLogger().error(`[${id}] could not be started: ${reason}`);
      await setState(id, { status: 'error', error: reason, pending: null });
    }
  }
  return { restart: false };
}
