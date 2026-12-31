// API: navigation menus

import type { Menu, MenuSave, MenuSummary, MenuTarget, ResolvedMenuItem } from '@pagepress/types';
import { fetchApi, toQuery } from './client';

export const menuKeys = {
  list: ['menus'] as const,
  detail: (id: string) => ['menus', id] as const,
  preview: (id: string) => ['menus', id, 'preview'] as const,
};

export const menusApi = {
  list: () => fetchApi<{ menus: MenuSummary[] }>('/menus'),
  get: (id: string) => fetchApi<{ menu: Menu }>(`/menus/${id}`),
  preview: (id: string) => fetchApi<{ items: ResolvedMenuItem[] }>(`/menus/${encodeURIComponent(id)}/preview`),
  targets: (q: string) => fetchApi<{ targets: Array<MenuTarget & { kind: string }> }>(`/menus/targets${toQuery({ q })}`),
  create: (name: string) => fetchApi<{ menu: Menu }>('/menus', { method: 'POST', body: JSON.stringify({ name }) }),
  save: (id: string, data: MenuSave) => fetchApi<{ menu: Menu }>(`/menus/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: string) => fetchApi<{ message: string }>(`/menus/${id}`, { method: 'DELETE' }),
};
