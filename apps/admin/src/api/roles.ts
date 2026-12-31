// PagePress v0.0.43 - 2026-12-31
// API: roles

import { fetchApi } from './client';
import type { Role } from './types';

/**
 * Roles management endpoints
 */
export const rolesApi = {
  list: () => fetchApi<{ roles: Role[] }>('/roles'),

  /** The permissions that active plugins add */
  pluginPermissions: () =>
    fetchApi<{ groups: Array<{ label: string; permissions: Array<{ name: string; label: string }> }> }>('/roles/plugin-permissions'),

  get: (id: string) => fetchApi<{ role: Role }>(`/roles/${id}`),

  create: (data: { name: string; description?: string; permissions: Record<string, boolean> }) =>
    fetchApi<{ role: Role }>('/roles', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  update: (id: string, data: { name?: string; description?: string | null; permissions?: Record<string, boolean> }) =>
    fetchApi<{ role: Role }>(`/roles/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  delete: (id: string) =>
    fetchApi<{ message: string }>(`/roles/${id}`, {
      method: 'DELETE',
    }),
};
