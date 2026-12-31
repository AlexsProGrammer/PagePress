// PagePress v0.0.43 - 2026-12-31
// API: pages

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { BulkResult } from '@pagepress/types';
import { fetchApi, toQuery } from './client';
import type { CreatePageData, Page, PageListResponse, UpdatePageData } from './types';
import { documentEndpoints } from './documents';

/**
 * Pages endpoints
 */
export const pagesApi = {
  /**
   * List pages and posts. `signal` cancels a request whose answer is no longer wanted
   */
  list: (params: PageListParams = {}, signal?: AbortSignal) =>
    fetchApi<PageListResponse>(`/pages${toQuery(params)}`, { signal }),

  /** One action on several pages */
  bulk: (action: 'publish' | 'unpublish' | 'author' | 'delete', ids: string[], authorId?: string) =>
    fetchApi<BulkResult>('/pages/bulk', { method: 'POST', body: JSON.stringify({ action, ids, authorId }) }),

  /**
   * Get a single page by ID
   */
  get: (id: string) => fetchApi<{ page: Page }>(`/pages/${id}`),

  /**
   * Create a new page
   */
  create: (data: CreatePageData) =>
    fetchApi<{ page: Page }>('/pages', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  /**
   * Update a page
   */
  update: (id: string, data: UpdatePageData) =>
    fetchApi<{ page: Page }>(`/pages/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  ...documentEndpoints('/pages'),

  /** `at` is a time on a clock in the time zone of the site, such as `2027-03-28T09:00`. Null cancels */
  schedule: (id: string, at: string | null) =>
    fetchApi<{ scheduledAt: string | null }>(`/pages/${id}/schedule`, { method: 'PUT', body: JSON.stringify({ at }) }),

  unpublish: (id: string) =>
    fetchApi<{ page: Page }>(`/pages/${id}/unpublish`, { method: 'POST' }),

  /**
   * Delete a page
   */
  delete: (id: string) =>
    fetchApi<{ message: string }>(`/pages/${id}`, {
      method: 'DELETE',
    }),

  /**
   * Duplicate a page
   */
  duplicate: (id: string) =>
    fetchApi<{ page: Page }>(`/pages/${id}/duplicate`, {
      method: 'POST',
    }),
};

export interface PageListParams {
  page?: number;
  limit?: number;
  tree?: boolean;
  type?: string;
  published?: boolean;
  changed?: boolean;
  search?: string;
  sortBy?: 'title' | 'createdAt' | 'updatedAt';
  sortOrder?: 'asc' | 'desc';
}

export const pageKeys = {
  all: ['pages'] as const,
  list: (params: PageListParams) => ['pages', 'list', params] as const,
};

/** An answer to an older filter is cancelled and never replaces a newer one */
export function usePageList(params: PageListParams, enabled = true) {
  return useQuery({
    queryKey: pageKeys.list(params),
    queryFn: ({ signal }) => pagesApi.list(params, signal),
    placeholderData: keepPreviousData,
    enabled,
  });
}
