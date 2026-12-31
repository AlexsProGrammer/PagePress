// PagePress v0.0.43 - 2026-12-31
// API: dashboard

import { fetchApi } from './client';
import type { AttentionItem, ChecklistItem, DashboardPage } from '@pagepress/types';

/**
 * What the dashboard widgets show
 */
export const dashboardApi = {
  recent: () => fetchApi<{ pages: DashboardPage[] }>('/dashboard/recent'),
  drafts: () => fetchApi<{ pages: DashboardPage[] }>('/dashboard/drafts'),
  checklist: () => fetchApi<{ items: ChecklistItem[] }>('/dashboard/checklist'),
  attention: () => fetchApi<{ items: AttentionItem[] }>('/dashboard/attention'),
};
