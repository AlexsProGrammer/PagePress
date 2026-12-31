// The files of a plugin that the browser loads: dist/admin.js in the admin, dist/client.css there and
// on the public pages. Only of plugins that are running

import * as fs from 'fs';
import * as path from 'path';
import { pluginDir } from './paths.js';
import { getLoaded, loadedPluginIds } from './runtime.js';

export const ASSET_BASE = '/pp-admin/api/plugin-assets';

export const ASSETS = {
  'admin.js': 'text/javascript; charset=utf-8',
  'client.css': 'text/css; charset=utf-8',
} as const;
export type AssetName = keyof typeof ASSETS;

export function assetPath(id: string, name: AssetName): string | null {
  if (!getLoaded(id)) return null;
  const file = path.join(pluginDir(id), 'dist', name);
  return fs.existsSync(file) ? file : null;
}

/** The address, which changes with the file */
export function assetUrl(id: string, name: AssetName): string | null {
  const file = assetPath(id, name);
  return file ? `${ASSET_BASE}/${id}/${name}?v=${Math.round(fs.statSync(file).mtimeMs)}` : null;
}

export function adminPlugins() {
  return loadedPluginIds().map((id) => {
    const { manifest } = getLoaded(id)!;
    return { id, name: manifest.name, version: manifest.version, script: assetUrl(id, 'admin.js'), style: assetUrl(id, 'client.css') };
  });
}

/** Stylesheets of the running plugins, for the <head> of public pages */
export function publicStylesheets(): string {
  return loadedPluginIds().map((id) => {
    const url = assetUrl(id, 'client.css');
    return url ? `<link rel="stylesheet" href="${url}">` : '';
  }).join('');
}
