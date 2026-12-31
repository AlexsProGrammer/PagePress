// PagePress v0.0.43 - 2026-12-31
// API: activityLogs

import { fetchApi } from './client';
import type { ActivityLogListResponse } from './types';

/**
 * Activity logs endpoints. `from` and `to` are days (YYYY-MM-DD), both included
 */
export const activityLogsApi = {
  list: (params?: { page?: number; limit?: number; action?: string; userId?: string; entityType?: string; from?: string; to?: string }, signal?: AbortSignal) => {
    const searchParams = new URLSearchParams();
    if (params?.page) searchParams.set('page', params.page.toString());
    if (params?.limit) searchParams.set('limit', params.limit.toString());
    if (params?.action) searchParams.set('action', params.action);
    if (params?.userId) searchParams.set('userId', params.userId);
    if (params?.entityType) searchParams.set('entityType', params.entityType);
    if (params?.from) searchParams.set('from', params.from);
    if (params?.to) searchParams.set('to', params.to);
    const query = searchParams.toString();
    return fetchApi<ActivityLogListResponse>(`/activity-logs${query ? `?${query}` : ''}`, { signal });
  },
};
