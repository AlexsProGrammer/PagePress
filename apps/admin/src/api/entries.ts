// API: content types, their entries, and categories and tags

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { BulkResult, ContentType, ContentTypeInput, FieldDefinition, Taxonomy, Term } from '@pagepress/types';
import { fetchApi, toQuery } from './client';
import { documentEndpoints } from './documents';
import type { Page } from './types';

export interface EntryRow {
  id: string;
  type: string;
  title: string;
  /** Empty for the main language of the site */
  locale?: string;
  slug: string;
  path: string | null;
  published: boolean;
  hasDraft: boolean;
  scheduledAt: string | null;
  authorUsername: string | null;
  createdAt: string;
  updatedAt: string;
  data: Record<string, unknown>;
}

/** One entry. It has the shape of a page, so that the builder can edit it */
export interface Entry extends Page {
  data: Record<string, unknown>;
  termIds: string[];
  /** What the relation fields refer to */
  relations: Array<{ id: string; title: string; path: string | null; published: boolean; deleted: boolean }>;
}

export interface EntryListParams {
  type: string;
  page?: number;
  limit?: number;
  search?: string;
  published?: boolean;
  changed?: boolean;
  term?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export interface ChangePreview {
  removed: Array<{ key: string; label: string; entries: number }>;
  renamed: Array<{ key: string; from: string; label: string; entries: number }>;
  converted: Array<{ key: string; label: string; from: string; to: string; failed: number; samples: string[] }>;
}

const send = <T>(method: string, path: string, body?: unknown) =>
  fetchApi<T>(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

export const entriesApi = {
  list: (params: EntryListParams, signal?: AbortSignal) =>
    fetchApi<{ entries: EntryRow[]; pagination: { page: number; limit: number; total: number; totalPages: number } }>(
      `/entries${toQuery(params)}`, { signal }),
  get: (id: string) => fetchApi<{ entry: Entry }>(`/entries/${id}`),
  create: (data: { type: string; title: string; slug?: string }) => send<{ entry: Entry }>('POST', '/entries', data),
  update: (id: string, data: {
    title?: string; slug?: string; data?: Record<string, unknown>; baseVersion?: number; termIds?: string[];
    
  }) => send<{ entry: Entry }>('PUT', `/entries/${id}`, data),
  ...documentEndpoints('/entries'),
  unpublish: (id: string) => send<{ page: Page }>('POST', `/entries/${id}/unpublish`),
  schedule: (id: string, at: string | null) => send<{ scheduledAt: string | null }>('PUT', `/entries/${id}/schedule`, { at }),
  duplicate: (id: string) => send<{ entry: Entry }>('POST', `/entries/${id}/duplicate`),
  delete: (id: string) => send<{ message: string }>('DELETE', `/entries/${id}`),
  bulk: (action: 'publish' | 'unpublish' | 'delete', ids: string[]) => send<BulkResult>('POST', '/entries/bulk', { action, ids }),
};

export const contentTypesApi = {
  list: () => fetchApi<{ types: ContentType[] }>('/content-types'),
  create: (input: ContentTypeInput) => send<{ type: ContentType }>('POST', '/content-types', input),
  import: (input: unknown) => send<{ type: ContentType }>('POST', '/content-types/import', input),
  export: (slug: string) => fetchApi<{ definition: unknown }>(`/content-types/${slug}/export`),
  update: (slug: string, data: {
    name?: string; icon?: string; fields?: FieldDefinition[]; settings?: ContentType['settings']; confirmRemove?: boolean;
  }) => send<{ type: ContentType }>('PUT', `/content-types/${slug}`, data),
  clean: (slug: string) => send<{ changed: number }>('POST', `/content-types/${slug}/clean`, {}),
  delete: (slug: string) => send<{ message: string }>('DELETE', `/content-types/${slug}`),
  taxonomies: () => fetchApi<{ taxonomies: Taxonomy[] }>('/content-types/taxonomies'),
  createTaxonomy: (name: string) => send<{ taxonomy: Taxonomy }>('POST', '/content-types/taxonomies', { name }),
  deleteTaxonomy: (id: string) => send<{ message: string }>('DELETE', `/content-types/taxonomies/${id}`),
  createTerm: (taxonomyId: string, name: string) => send<{ term: Term }>('POST', `/content-types/taxonomies/${taxonomyId}/terms`, { name }),
  renameTerm: (id: string, name: string) => send<{ message: string }>('PUT', `/content-types/terms/${id}`, { name }),
  deleteTerm: (id: string) => send<{ message: string }>('DELETE', `/content-types/terms/${id}`),
};

export const entryKeys = {
  all: ['entries'] as const,
  list: (params: EntryListParams) => ['entries', 'list', params] as const,
};
export const contentTypeKeys = { all: ['content-types'] as const, taxonomies: ['taxonomies'] as const };

export function useContentTypes(enabled = true) {
  return useQuery({ queryKey: contentTypeKeys.all, queryFn: async () => (await contentTypesApi.list()).types, staleTime: 60_000, enabled });
}

export function useEntryList(params: EntryListParams, enabled = true) {
  return useQuery({
    queryKey: entryKeys.list(params),
    queryFn: ({ signal }) => entriesApi.list(params, signal),
    placeholderData: keepPreviousData,
    enabled,
  });
}
