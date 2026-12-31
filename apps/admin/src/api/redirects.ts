// PagePress v0.0.43 - 2026-12-31
// API: redirects

import { fetchApi } from './client';
import type { MissingAddress, Redirect, RedirectInput } from './types';

export const redirectsApi = {
  /**
   * List the redirects, a page at a time
   */
  list: (params: { page?: number; limit?: number } = {}) => {
    const searchParams = new URLSearchParams();
    if (params.page) searchParams.set('page', params.page.toString());
    if (params.limit) searchParams.set('limit', params.limit.toString());
    const query = searchParams.toString();
    return fetchApi<{
      redirects: Redirect[];
      pagination: { page: number; limit: number; total: number; totalPages: number };
    }>(`/redirects${query ? `?${query}` : ''}`);
  },

  /**
   * The addresses that visitors asked for most, which do not exist
   */
  missing: (limit = 50) => fetchApi<{ paths: MissingAddress[] }>(`/redirects/not-found?limit=${limit}`),

  create: (data: RedirectInput) =>
    fetchApi<{ redirect: Redirect }>('/redirects', { method: 'POST', body: JSON.stringify(data) }),

  update: (id: string, data: Partial<RedirectInput>) =>
    fetchApi<{ redirect: Redirect }>(`/redirects/${id}`, { method: 'PUT', body: JSON.stringify(data) }),

  delete: (id: string) => fetchApi<{ message: string }>(`/redirects/${id}`, { method: 'DELETE' }),
};
