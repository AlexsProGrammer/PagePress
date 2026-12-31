// Loads dist/admin.js and dist/client.css of the running plugins and lets each add what it has.
// A plugin that fails is noted and left out; the admin goes on

import { getBlock, registerBlock } from '@pagepress/blocks';
import type { AdminPlugin, AdminPluginContext } from '@pagepress/plugin-sdk/admin';
import { fetchApi } from '@/api/client';
import { pluginsApi, type AdminPluginFile } from '@/api/plugins';
import { exposeHost } from './host';
import { EMPTY, usePluginStore, type Contributions } from './store';

const TIMEOUT_MS = 10_000;

export function createAdminContext(
  plugin: Pick<AdminPluginFile, 'id' | 'name' | 'version'>,
  into: Contributions,
): AdminPluginContext {
  const owner = { pluginId: plugin.id, pluginName: plugin.name };
  const add = <K extends keyof Contributions>(list: K) => (entry: object) => {
    (into[list] as object[]).push({ ...entry, ...owner });
  };
  const call = <T>(method: string, path: string, body?: unknown) => fetchApi<T>(`/x/${plugin.id}${path}`, {
    method, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return {
    id: plugin.id,
    version: plugin.version,
    admin: {
      addPage: add('pages'),
      addNavItem: add('navItems'),
      addDashboardWidget: add('widgets'),
      addPageListColumn: add('columns'),
      addBuilderPanel: add('panels'),
      addInspectorSection: add('sections'),
      addCommand: add('commands'),
      addEntryPanel: add('entryPanels'),
      setSettingsPage: (component) => add('settingsPages')({ component }),
    },
    blocks: {
      register: (block) => {
        if (!block.name.startsWith(`${plugin.id}/`)) throw new Error(`The name of a block starts with "${plugin.id}/"`);
        if (!getBlock(block.name)) registerBlock(block);
      },
    },
    api: {
      get: (path) => call('GET', path),
      post: (path, body) => call('POST', path, body ?? {}),
      put: (path, body) => call('PUT', path, body ?? {}),
      delete: (path) => call('DELETE', path),
    },
  };
}

function within<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    promise,
    new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error(`It did not load within ${TIMEOUT_MS / 1000} seconds`)), TIMEOUT_MS);
    }),
  ]).finally(() => clearTimeout(timer));
}

type Importer = (url: string) => Promise<{ default?: AdminPlugin }>;
const importModule: Importer = (url) => import(/* @vite-ignore */ url) as Promise<{ default?: AdminPlugin }>;

export async function startAdminPlugins(files: AdminPluginFile[], load: Importer = importModule): Promise<void> {
  exposeHost();
  const all: Contributions = structuredClone(EMPTY);
  const errors: Record<string, string> = {};
  for (const file of files) {
    if (file.style) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = file.style;
      document.head.appendChild(link);
    }
    if (!file.script) continue;
    try {
      const own: Contributions = structuredClone(EMPTY);
      await within((async () => {
        const module = await load(file.script!);
        if (typeof module.default?.setup !== 'function') throw new Error('dist/admin.js has no default export with a setup function');
        await module.default.setup(createAdminContext(file, own));
      })());
      // Only what a plugin added that started completely
      for (const key of Object.keys(all) as Array<keyof Contributions>) (all[key] as unknown[]).push(...own[key]);
    } catch (error) {
      console.error(`The admin part of the plugin "${file.id}" failed`, error);
      errors[file.id] = error instanceof Error ? error.message : String(error);
    }
  }
  usePluginStore.setState({ ...all, errors, ready: true });
}

let loading: Promise<void> | null = null;

/** Once per visit. A change of plugins restarts the server, and the admin is loaded anew then */
export function loadAdminPlugins(): Promise<void> {
  loading ??= pluginsApi.adminFiles()
    .then(({ plugins }) => startAdminPlugins(plugins))
    .catch((error: unknown) => {
      // Tried again the next time. The admin works without them
      console.error('The plugins could not be loaded', error);
      loading = null;
      usePluginStore.setState({ ready: true });
    });
  return loading;
}
