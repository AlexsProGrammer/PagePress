// Where plugins live: data/plugins/<id>, next to the database. Folders that start with a dot are ours.
// No app code that opens the database may be imported here, see recovery.ts

import * as fs from 'fs';
import * as path from 'path';
import { env } from '../env.js';

export const PLUGIN_ID = /^[a-z][a-z0-9-]{1,39}$/;

/** IDs that would be mistaken for the core: hook owners and the groups of its permissions */
export const RESERVED_IDS = new Set([
  'core', 'pagepress', 'pages', 'media', 'templates', 'theme', 'settings', 'users', 'roles', 'invites', 'logs', 'code', 'plugins',
]);

export function pluginsDir(): string {
  return path.join(path.dirname(path.resolve(env.DATABASE_URL.replace('file:', ''))), 'plugins');
}

/** The folder of a plugin. The ID is checked, so that it cannot leave the plugins folder */
export function pluginDir(id: string): string {
  if (!PLUGIN_ID.test(id)) throw new Error(`Not a plugin ID: ${id}`);
  return path.join(pluginsDir(), id);
}

export const previousDir = (id: string) => path.join(pluginsDir(), '.previous', path.basename(pluginDir(id)));
export const stagingDir = () => path.join(pluginsDir(), '.staging');
/** Written before a plugin is started, deleted afterwards. Still there at the next start: it crashed the server */
export const markerFile = () => path.join(pluginsDir(), '.loading.json');
/** What recovery.ts found, for the loader to write into the database */
export const failureFile = () => path.join(pluginsDir(), '.failed.json');

/** Create the folders. The package.json makes the .js files of plugins ES modules */
export function ensurePluginsDir(): void {
  fs.mkdirSync(pluginsDir(), { recursive: true });
  const manifest = path.join(pluginsDir(), 'package.json');
  if (!fs.existsSync(manifest)) fs.writeFileSync(manifest, '{ "type": "module" }\n');
}
