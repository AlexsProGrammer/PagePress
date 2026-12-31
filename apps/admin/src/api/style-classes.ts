// PagePress v0.0.43 - 2026-12-31
// API: styleClasses

import { fetchApi } from './client';
import type { StyleBag, StyleClass, StyleClassCategory, StyleClassUsage } from '@pagepress/types';

/**
 * Style class endpoints: reusable styling that elements apply by ID
 */
export const styleClassesApi = {
  list: () => fetchApi<{ styleClasses: StyleClass[] }>('/style-classes'),

  /** Where the class is applied, before it is changed or deleted */
  usage: (id: string) => fetchApi<{ usage: StyleClassUsage }>(`/style-classes/${id}/usage`),

  create: (data: { name: string; label?: string; category?: StyleClassCategory; styling?: StyleBag }) =>
    fetchApi<{ styleClass: StyleClass }>('/style-classes', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  update: (id: string, data: { name?: string; label?: string; category?: StyleClassCategory; styling?: StyleBag }) =>
    fetchApi<{ styleClass: StyleClass }>(`/style-classes/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  delete: (id: string) =>
    fetchApi<{ message: string }>(`/style-classes/${id}`, { method: 'DELETE' }),

  /** Classes kept in a browser by an earlier version. Names that exist are skipped */
  import: (classes: Array<{ name: string; label?: string; category?: StyleClassCategory; styling?: StyleBag }>) =>
    fetchApi<{ imported: Array<{ id: string; name: string }>; skipped: string[]; count: number }>('/style-classes/import', {
      method: 'POST',
      body: JSON.stringify({ classes }),
    }),
};
