// PagePress v0.0.43 - 2026-12-31
// API: globalElements

import { fetchApi } from './client';
import type { GlobalElement, GlobalElementSummary, GlobalElementUses } from './types';
import { documentEndpoints } from './documents';

export const globalElementsApi = {
  ...documentEndpoints('/global-elements'),

  list: () => fetchApi<{ globalElements: GlobalElementSummary[] }>('/global-elements'),

  get: (id: string) => fetchApi<{ globalElement: GlobalElement }>(`/global-elements/${id}`),

  create: (data: { name: string; tree: object; sourcePageId?: string }) =>
    fetchApi<{ globalElement: GlobalElement }>('/global-elements', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  rename: (id: string, name: string) =>
    fetchApi<{ globalElement: GlobalElement }>(`/global-elements/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ name }),
    }),

  uses: (id: string) => fetchApi<GlobalElementUses>(`/global-elements/${id}/uses`),

  /** The published element as HTML and CSS, for the canvas */
  render: (id: string, prefix: string) =>
    fetchApi<{ name: string; hasDraft: boolean; html: string; css: string }>(
      `/global-elements/${id}/render?prefix=${encodeURIComponent(prefix)}`,
    ),

  /** `detach` first turns every use into ordinary elements */
  delete: (id: string, detach = false) =>
    fetchApi<{ message: string; detachedFrom: number }>(`/global-elements/${id}${detach ? '?detach=true' : ''}`, {
      method: 'DELETE',
    }),
};
