// PagePress v0.0.43 - 2026-12-31
// API: sectionTemplates

import { API_BASE_URL, fetchApi } from './client';
import type { CreateSectionTemplateData, SectionTemplate, SectionTemplateListResponse, UpdateSectionTemplateData } from './types';

/**
 * Section template endpoints — reusable saved blocks/sections
 */
export const sectionTemplatesApi = {
  list: (params?: { page?: number; limit?: number; category?: string; search?: string }, signal?: AbortSignal) => {
    const searchParams = new URLSearchParams();
    if (params?.page) searchParams.set('page', params.page.toString());
    if (params?.limit) searchParams.set('limit', params.limit.toString());
    if (params?.category) searchParams.set('category', params.category);
    if (params?.search) searchParams.set('search', params.search);
    const query = searchParams.toString();
    return fetchApi<SectionTemplateListResponse>(`/section-templates${query ? `?${query}` : ''}`, { signal });
  },

  getCategories: () =>
    fetchApi<{ categories: Record<string, number> }>('/section-templates/categories'),

  get: (id: string) => fetchApi<{ sectionTemplate: SectionTemplate }>(`/section-templates/${id}`),

  create: (data: CreateSectionTemplateData) =>
    fetchApi<{ sectionTemplate: SectionTemplate }>('/section-templates', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  update: (id: string, data: UpdateSectionTemplateData) =>
    fetchApi<{ sectionTemplate: SectionTemplate }>(`/section-templates/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  /** The template rendered like a page */
  previewUrl: (id: string) => `${API_BASE_URL}/section-templates/${id}/preview`,

  delete: (id: string) =>
    fetchApi<{ message: string }>(`/section-templates/${id}`, {
      method: 'DELETE',
    }),

  import: (templates: Array<{ name: string; description?: string; category?: string; contentJson: Record<string, unknown> }>) =>
    fetchApi<{ imported: Array<{ id: string; name: string }>; count: number }>('/section-templates/import', {
      method: 'POST',
      body: JSON.stringify({ templates }),
    }),

  export: (params?: { ids?: string[]; category?: string }) =>
    fetchApi<{ templates: Array<{ name: string; description: string | null; category: string; contentJson: Record<string, unknown> }>; count: number }>('/section-templates/export', {
      method: 'POST',
      body: JSON.stringify(params ?? {}),
    }),
};
