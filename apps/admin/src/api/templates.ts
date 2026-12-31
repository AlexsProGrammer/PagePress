// PagePress v0.0.43 - 2026-12-31
// API: templates

import type { TemplateChoice, TemplateType } from '@pagepress/types';
import { fetchApi, toQuery } from './client';
import type { CreateTemplateData, Page, TemplateListResponse, UpdateTemplateData } from './types';

/**
 * Template endpoints — page-level templates (header, footer, 404, custom)
 */
export const templatesApi = {
  list: (params?: { page?: number; limit?: number; templateType?: string; search?: string }, signal?: AbortSignal) => {
    const searchParams = new URLSearchParams();
    if (params?.page) searchParams.set('page', params.page.toString());
    if (params?.limit) searchParams.set('limit', params.limit.toString());
    if (params?.templateType) searchParams.set('templateType', params.templateType);
    if (params?.search) searchParams.set('search', params.search);
    const query = searchParams.toString();
    return fetchApi<TemplateListResponse>(`/templates${query ? `?${query}` : ''}`, { signal });
  },

  get: (id: string) => fetchApi<{ template: Page }>(`/templates/${id}`),

  create: (data: CreateTemplateData) =>
    fetchApi<{ template: Page }>('/templates', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  update: (id: string, data: UpdateTemplateData) =>
    fetchApi<{ template: Page }>(`/templates/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  delete: (id: string, replacementId?: string) =>
    fetchApi<{ message: string }>(`/templates/${id}${replacementId ? `?replacementId=${encodeURIComponent(replacementId)}` : ''}`, {
      method: 'DELETE',
    }),

  duplicate: (id: string) =>
    fetchApi<{ template: Page }>(`/templates/${id}/duplicate`, {
      method: 'POST',
    }),

  /** Which header, footer and entry template wins, and why */
  resolve: (target: { id?: string; type?: string; list?: 'archive' | 'category' | 'search' | 'notfound' }) =>
    fetchApi<{ choices: Partial<Record<TemplateType, TemplateChoice>> }>(`/templates/resolve${toQuery(target)}`),

  getSystem: () =>
    fetchApi<{ systemTemplates: Record<string, Page | null> }>('/templates/system'),
};
