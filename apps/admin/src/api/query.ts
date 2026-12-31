// API: what the builder needs to show loops and entry templates with real entries

import type { ContentItem } from '@pagepress/plugin-sdk';
import { fetchApi, toQuery } from './client';

export interface LoopPreview {
  html: string;
  css: string;
  items: ContentItem[];
}

export const queryApi = {
  /** A certain entry, or the newest published one of a type */
  item: (params: { entryId?: string; type?: string }) =>
    fetchApi<{ item: ContentItem | null }>(`/query/item${toQuery(params)}`),
  preview: (data: { content: Record<string, unknown>; entryId?: string }, signal?: AbortSignal) =>
    fetchApi<LoopPreview>('/query/preview', { method: 'POST', body: JSON.stringify(data), signal }),
};
