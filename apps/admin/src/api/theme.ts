// PagePress v0.0.43 - 2026-12-31
// API: theme

import { fetchApi, fetchApiFormData } from './client';
import type { GlobalThemeSettings, PageSettings, PageSettingsResponse, ThemeSettingsResponse } from './types';

export interface StoredSeo {
  seo?: { metaTitle?: string; metaDescription?: string; noIndex?: boolean; noFollow?: boolean };
}

/**
 * Theme endpoints - global styling and page settings
 */
export const themeApi = {
  /**
   * Get global theme settings
   */
  get: () => fetchApi<ThemeSettingsResponse>('/theme'),

  /**
   * Update global theme settings
   */
  update: (data: Partial<GlobalThemeSettings>) =>
    fetchApi<ThemeSettingsResponse>('/theme', {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  /** Have the server fetch a Google font and keep it */
  installFont: (family: string, weights: number[]) =>
    fetchApi<ThemeSettingsResponse>('/theme/fonts/google', {
      method: 'POST',
      body: JSON.stringify({ family, weights }),
    }),

  /** Upload a WOFF2 file */
  uploadFont: (file: File, family: string, weight: string, style: string) => {
    const formData = new FormData();
    // Fields before the file: the server reads them in this order
    formData.append('family', family);
    formData.append('weight', weight);
    formData.append('style', style);
    formData.append('file', file);
    return fetchApiFormData<ThemeSettingsResponse>('/theme/fonts/upload', formData);
  },

  removeFont: (id: string) =>
    fetchApi<ThemeSettingsResponse>(`/theme/fonts/${id}`, { method: 'DELETE' }),

  /**
   * Get page-specific settings
   */
  /** The search engine settings in the shape the server stores and the public page reads */
  getStoredSeo: (pageId: string) => fetchApi<{ settings: StoredSeo }>(`/theme/page/${pageId}`),

  updateStoredSeo: (pageId: string, seo: NonNullable<StoredSeo['seo']>) =>
    fetchApi<{ settings: StoredSeo }>(`/theme/page/${pageId}`, { method: 'PUT', body: JSON.stringify({ seo }) }),

  getPageSettings: (pageId: string) =>
    fetchApi<PageSettingsResponse>(`/theme/page/${pageId}`),

  /**
   * Update page-specific settings
   */
  updatePageSettings: (pageId: string, data: Partial<PageSettings>) =>
    fetchApi<PageSettingsResponse>(`/theme/page/${pageId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
};
