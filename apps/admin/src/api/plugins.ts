// API: plugins

import { fetchApi, fetchApiFormData } from './client';

export interface AdminPluginFile {
  id: string;
  name: string;
  version: string;
  script: string | null;
  style: string | null;
}

export interface PluginProvides {
  blocks: string[];
  adminPages: string[];
  hooks: string[];
  tables: string[];
}

export interface PluginDetails {
  id: string;
  name: string;
  icon: string | null;
  version: string;
  description: string;
  requires: { pagepress?: string; plugins?: Record<string, string> };
  permissions: string[];
  provides: PluginProvides;
  changelog: string | null;
}

export interface InstalledPlugin extends PluginDetails {
  registered: { blocks: string[]; routes: string[]; hooks: string[]; permissions: string[] } | null;
  hasSettings: boolean;
  hasAdmin: boolean;
  status: 'active' | 'inactive' | 'error';
  error: string | null;
  loaded: boolean;
  restartPending: boolean;
}

export type InspectedPlugin = PluginDetails & { installedVersion: string | null };

export type PluginSource = { type: 'zip'; file: File } | { type: 'npm'; name: string; version?: string };

export interface PluginList {
  plugins: InstalledPlugin[];
  locked: boolean;
  safeMode: boolean;
  notice: string;
}

export type SettingsControl = { label: string; hint?: string } & (
  | { type: 'text' | 'link' | 'color' | 'switch' | 'list' | 'code' }
  | { type: 'number'; min?: number; max?: number; step: number }
  | { type: 'select'; options: Array<{ value: string | number; label: string }> }
  | { type: 'image'; accept: 'image' }
);

export interface HookOverview {
  name: string;
  kind: 'action' | 'filter' | 'guard';
  description: string;
  handlers: Array<{ owner: string; priority: number; calls: number; averageMs: number; maxMs: number }>;
  errors: Array<{ hook: string; owner: string; message: string; at: string }>;
}

function send<T>(path: string, source: PluginSource, accept: boolean): Promise<T> {
  if (source.type === 'zip') {
    const form = new FormData();
    form.append('file', source.file);
    return fetchApiFormData<T>(`${path}${accept ? '?acceptFullAccess=true' : ''}`, form);
  }
  const { name, version } = source;
  return fetchApi<T>(path, {
    method: 'POST',
    body: JSON.stringify({ name, ...(version ? { version } : {}), ...(accept ? { acceptFullAccess: true } : {}) }),
  });
}

const post = <T>(path: string) => fetchApi<T>(path, { method: 'POST', body: '{}' });

export const pluginsApi = {
  adminFiles: () => fetchApi<{ plugins: AdminPluginFile[] }>('/plugins/admin'),
  list: () => fetchApi<PluginList>('/plugins'),
  inspect: (source: PluginSource) => send<{ plugin: InspectedPlugin }>('/plugins/inspect', source, false),
  install: (source: PluginSource) => send<{ plugin: { id: string } }>('/plugins', source, true),
  update: (id: string, source: PluginSource) => send<{ plugin: { id: string } }>(`/plugins/${id}/update`, source, true),
  activate: (id: string) => post(`/plugins/${id}/activate`),
  deactivate: (id: string) => post(`/plugins/${id}/deactivate`),
  data: (id: string) => fetchApi<{ tables: string[]; hasSettings: boolean }>(`/plugins/${id}/data`),
  remove: (id: string, deleteData: boolean) =>
    fetchApi(`/plugins/${id}`, { method: 'DELETE', body: JSON.stringify({ deleteData }) }),
  settings: (id: string) =>
    fetchApi<{ settings: Record<string, unknown>; controls: Record<string, SettingsControl> }>(`/plugins/${id}/settings`),
  saveSettings: (id: string, values: Record<string, unknown>) =>
    fetchApi<{ settings: Record<string, unknown> }>(`/plugins/${id}/settings`, { method: 'PUT', body: JSON.stringify(values) }),
  hooks: () => fetchApi<{ hooks: HookOverview[] }>('/plugins/hooks'),
  /** Fails while the server is restarting */
  ready: () => fetchApi('/health/ready'),
};
