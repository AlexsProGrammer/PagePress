// The plugins that are loaded in this process: what each one registered, and how often it failed.
// Loading happens once, at start. What fails here never stops the server

import * as fs from 'fs';
import * as path from 'path';
import { pathToFileURL } from 'url';
import react from 'react';
import { z } from 'zod';
import * as drizzle from 'drizzle-orm';
import * as sqlite from 'drizzle-orm/sqlite-core';
import { eq } from 'drizzle-orm';
import { registerBlock, unregisterBlock } from '@pagepress/blocks';
import type { Plugin, PluginContext, PluginRoute, Schema } from '@pagepress/plugin-sdk';
import { db } from '../db.js';
import { plugins } from '../schema.js';
import { hooks } from '../hooks.js';
import { env } from '../env.js';
import { addPluginPermissions, removePluginPermissions } from './permission-registry.js';
import { pluginDir } from './paths.js';
import type { Manifest } from './manifest.js';
import { addJob, defineJob, undefineJobs } from '../jobs.js';
import { linkBase, sendEmail } from '../email.js';
import { decryptSecret, encryptSecret } from '../secrets.js';
import { emailSchema } from '../validation.js';
import { contentTypeInputSchema, type ContentTypeInput } from '@pagepress/types';
import { definePluginType } from '../content-types.js';
import { csvCell, parseCsv } from '@pagepress/types';
import { cleanData, createPluginEntry, defineTaxonomy, ensurePage, ensureTemplate, findEntries, getPluginEntry, updatePluginEntry } from './content.js';

/** This many errors within the window deactivate a plugin */
export const ERROR_LIMIT = 10;
export const ERROR_WINDOW_MS = 5 * 60 * 1000;
const STEP_TIMEOUT_MS = 30_000;

export interface Logger {
  info: (message: string) => void;
  warn: (message: string) => void;
  error: (message: string) => void;
}

export interface LoadedPlugin {
  manifest: Manifest;
  module: Plugin;
  context: PluginContext;
  routes: PluginRoute[];
  settingsSchema?: Schema;
  service?: unknown;
  blocks: string[];
  contentTypes: ContentTypeInput[];
  taxonomies: Array<{ slug: string; name: string }>;
}

const loaded = new Map<string, LoadedPlugin>();
const failures = new Map<string, number[]>();
/** Owners that are not installed plugins (server scripts) take note of their errors themselves */
const watchers = new Map<string, ErrorWatcher>();

export interface ErrorWatcher {
  failed: (error: unknown) => Promise<void>;
  deactivated: (message: string) => Promise<void>;
}
export const watchErrors = (id: string, watcher: ErrorWatcher) => { watchers.set(id, watcher); };
/** The loaded installed plugins, without the server scripts */
export const loadedPluginIds = () => loadedIds().filter((id) => !watchers.has(id));
let logger: Logger = console;

export const setPluginLogger = (next: Logger) => { logger = next; };
export const pluginLogger = () => logger;
export const getLoaded = (id: string) => loaded.get(id);
export const loadedIds = () => [...loaded.keys()];

/** Read dist/server.js. The query makes a changed file load again in a running process */
export async function importPlugin(id: string): Promise<Plugin> {
  const file = path.join(pluginDir(id), 'dist', 'server.js');
  const url = `${pathToFileURL(file).href}?v=${fs.statSync(file).mtimeMs}`;
  const module = (await import(/* @vite-ignore */ url)) as { default?: Partial<Plugin> };
  if (typeof module.default?.setup !== 'function') throw new Error('dist/server.js has no default export with a setup function');
  return module.default as Plugin;
}

/** A step of a plugin, with a time limit. A loop that never yields cannot be stopped this way */
export async function step(name: string, run: () => unknown): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.resolve().then(run),
      new Promise((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`${name} took longer than ${STEP_TIMEOUT_MS / 1000} seconds`)), STEP_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function readSettings(id: string): Promise<Record<string, unknown>> {
  const [row] = await db.select({ settings: plugins.settings }).from(plugins).where(eq(plugins.id, id));
  return row?.settings ?? {};
}

/** Check the values against the schema of the plugin, if it has one, and store them */
export async function writeSettings(id: string, values: Record<string, unknown>, schema?: Schema): Promise<Record<string, unknown>> {
  const merged = { ...await readSettings(id), ...values };
  const checked = (schema ? schema.parse(merged) : merged) as Record<string, unknown>;
  await db.update(plugins).set({ settings: checked }).where(eq(plugins.id, id));
  return checked;
}

function checkRoute(entry: LoadedPlugin, route: PluginRoute): void {
  const where = `Route ${route.method} ${route.path}`;
  if (!route.path.startsWith('/')) throw new Error(`${where}: the path starts with /`);
  if (route.public !== true && !route.permission) throw new Error(`${where} needs a permission, or \`public: true\``);
  if (['POST', 'PUT', 'PATCH'].includes(route.method) && !route.body) throw new Error(`${where} needs a \`body\` schema`);
  if (typeof route.handler !== 'function') throw new Error(`${where} has no handler`);
  if (entry.routes.some((r) => r.method === route.method && r.path === route.path)) throw new Error(`${where} is registered twice`);
}

export function createContext(manifest: Manifest, module: Plugin): LoadedPlugin {
  const { id, version } = manifest;
  const entry = { manifest, module, routes: [], blocks: [], contentTypes: [], taxonomies: [] } as unknown as LoadedPlugin;
  const owner = { owner: id };
  const context: PluginContext = {
    id,
    version,
    log: {
      info: (message) => logger.info(`[${id}] ${message}`),
      warn: (message) => logger.warn(`[${id}] ${message}`),
      error: (message, error) => logger.error(`[${id}] ${message}${error ? `: ${String(error)}` : ''}`),
    },
    actions: {
      on: (name, handler, options) => hooks.actions.on(name, handler, { ...options, ...owner }),
      emit: (name, payload) => hooks.actions.emit(name, payload),
    },
    filters: {
      on: (name, handler, options) => hooks.filters.on(name, handler, { ...options, ...owner }),
      has: (name) => hooks.filters.has(name),
      apply: (name, value, ctx) => hooks.filters.apply(name, value, ctx),
      applySync: (name, value, ctx) => hooks.filters.applySync(name, value, ctx),
    },
    hooks: { define: (name, info) => hooks.define(name, info) },
    blocks: {
      register: (block) => {
        if (!block.name.startsWith(`${id}/`)) throw new Error(`The name of a block starts with "${id}/", not "${block.name}"`);
        registerBlock(block);
        entry.blocks.push(block.name);
      },
    },
    content: {
      defineType: (type) => { entry.contentTypes.push(contentTypeInputSchema.parse(type)); },
      defineTaxonomy: (slug, name) => { entry.taxonomies.push({ slug, name }); },
      find: (query) => findEntries(id, query),
      get: (entryId) => getPluginEntry(id, entryId),
      create: (user, type, input) => createPluginEntry(id, user, type, input),
      update: (user, entryId, input) => updatePluginEntry(id, user, entryId, input),
      clean: (type, data) => cleanData(id, type, data),
    },
    templates: {
      ensure: (template) => ensureTemplate(id, template),
    },
    routes: {
      add: (route) => {
        // A short permission is one of the plugin itself
        const full = route.permission && !route.permission.includes('.') ? { ...route, permission: `${id}.${route.permission}` } : route;
        checkRoute(entry, full);
        entry.routes.push(full);
      },
    },
    pages: { ensure: (page) => ensurePage(id, page) },
    secrets: { encrypt: encryptSecret, decrypt: decryptSecret },
    db: { orm: db, prefix: `plg_${id}_`, table: (name) => `plg_${id}_${name}` },
    settings: {
      define: (schema) => { entry.settingsSchema = schema; },
      get: async () => {
        const values = await readSettings(id);
        return (entry.settingsSchema ? entry.settingsSchema.parse(values) : values) as Record<string, unknown>;
      },
      set: (values) => writeSettings(id, values, entry.settingsSchema),
    },
    permissions: { add: (list) => addPluginPermissions(id, manifest.name, list) },
    services: {
      provide: (service) => { entry.service = service; },
      get: <T>(other: string) => loaded.get(other)?.service as T | undefined,
    },
    jobs: {
      define: (name, handler, options) => {
        defineJob(`plugin:${id}:${name}`, {
          schedule: options?.schedule,
          handler: async (payload) => {
            try {
              await handler(payload);
            } catch (error) {
              await recordPluginError(id, error);
              throw error;
            }
          },
        });
      },
      add: async (name, payload, options) => {
        const uniqueKey = options?.uniqueKey ? `plugin:${id}:${options.uniqueKey}` : undefined;
        await addJob(`plugin:${id}:${name}`, payload, { runAt: options?.runAt, uniqueKey });
      },
    },
    siteUrl: () => linkBase(),
    email: {
      send: async ({ to, subject, text, attachments }) => {
        await sendEmail({
          to: emailSchema.parse(to), template: 'custom', subject, text,
          attachments: attachments?.map(({ filename, contentType, content }) => ({ filename, contentType, content: Buffer.from(content).toString('base64') })),
        });
      },
    },
    libs: { react, z, drizzle, sqlite, csv: { parse: (text) => parseCsv(text, { rows: Infinity, columns: 200 }), cell: csvCell } },
  };
  entry.context = context;
  return entry;
}

/** Take away everything a plugin registered */
export function unload(id: string): void {
  hooks.removeOwner(id);
  removePluginPermissions(id);
  undefineJobs(`plugin:${id}:`);
  // Also the blocks of a setup that failed halfway
  for (const name of loaded.get(id)?.blocks ?? []) unregisterBlock(name);
  loaded.delete(id);
  failures.delete(id);
  watchers.delete(id);
}

/** Run `setup` of a plugin. What it registered counts only when it succeeds */
export async function startPlugin(manifest: Manifest, module: Plugin): Promise<void> {
  const entry = createContext(manifest, module);
  try {
    await step('setup', () => module.setup(entry.context));
    for (const taxonomy of entry.taxonomies) await defineTaxonomy(taxonomy.slug, taxonomy.name);
    for (const type of entry.contentTypes) await definePluginType(manifest.id, type);
  } catch (error) {
    for (const name of entry.blocks) unregisterBlock(name);
    unload(manifest.id);
    throw error;
  }
  loaded.set(manifest.id, entry);
}

/** Count an error of a plugin. Too many of them in a short time deactivate it, without a restart */
export async function recordPluginError(id: string, error: unknown, now = Date.now()): Promise<void> {
  if (!loaded.has(id)) return;
  const watcher = watchers.get(id);
  await watcher?.failed(error).catch((cause: unknown) => logger.error(`[${id}] Could not store the error: ${String(cause)}`));
  const recent = [...(failures.get(id) ?? []).filter((at) => now - at < ERROR_WINDOW_MS), now];
  failures.set(id, recent);
  if (recent.length < ERROR_LIMIT) return;

  const message = `Deactivated after ${ERROR_LIMIT} errors in ${ERROR_WINDOW_MS / 60_000} minutes. The last one: ${String(error)}`;
  unload(id);
  logger.error(`[${id}] ${message}`);
  try {
    if (watcher) return await watcher.deactivated(message);
    await db.update(plugins).set({ status: 'error', error: message, pending: null }).where(eq(plugins.id, id));
  } catch (cause) {
    logger.error(`[${id}] Could not store that the plugin was deactivated: ${String(cause)}`);
  }
}

hooks.onFailure((owner, error) => { void recordPluginError(owner, error); });

export const safeMode = () => env.PAGEPRESS_SAFE_MODE;
