// PagePress v0.0.43 - 2026-12-31
// API: search

import { fetchApi } from './client';
import type { SearchResult } from '@pagepress/types';

/**
 * Global element endpoints — elements synced across all page instances
 */
/** Only finds what the permissions of the user allow */
export const searchApi = (q: string) => fetchApi<{ results: SearchResult[] }>(`/search?q=${encodeURIComponent(q)}`);
