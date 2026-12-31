// API: starters, the layouts that come with PagePress

import type { StarterKind, StarterSummary } from '@pagepress/types';
import { API_BASE_URL, fetchApi } from './client';

export const startersApi = {
  list: (signal?: AbortSignal) => fetchApi<{ starters: StarterSummary[] }>('/starters', { signal }),
  previewUrl: (id: string) => `${API_BASE_URL}/starters/${id}/preview`,
  content: (id: string, variables: Record<string, string>) => fetchApi<{ kind: StarterKind; content: Record<string, unknown> }>(
    `/starters/${id}/content`, { method: 'POST', body: JSON.stringify({ variables }) },
  ),
};
