// PagePress v0.0.43 - 2026-12-31
// API: dynamicData

import { fetchApi } from './client';
import type { DynamicDataSourceItem } from './types';

/**
 * Dynamic data endpoints — resolve dynamic tags and list available sources
 */
export const dynamicDataApi = {
  /**
   * Resolve dynamic data fields to their current values
   */
  resolve: (fields: string[], context?: { pageId?: string; userId?: string }) =>
    fetchApi<{ resolved: Record<string, string> }>('/dynamic-data/resolve', {
      method: 'POST',
      body: JSON.stringify({ fields, context }),
    }),

  /**
   * Get available dynamic data sources for the picker UI
   */
  sources: () =>
    fetchApi<{ sources: DynamicDataSourceItem[] }>('/dynamic-data/sources'),
};
