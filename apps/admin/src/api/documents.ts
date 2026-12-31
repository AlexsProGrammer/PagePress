// PagePress v0.0.43 - 2026-12-31
// Saving, publishing and history, the same for pages and global elements

import { API_BASE_URL, fetchApi } from './client';
import type { Page, PageRevisionSummary } from './types';

/** Drafts, publishing and revisions, the same for pages and global elements */
export function documentEndpoints(base: '/pages' | '/global-elements' | '/entries') {
  return {
    /**
     * Save work in progress. Fails with 409 if `baseVersion` is no longer the latest
     */
    saveDraft: (id: string, data: { contentJson: Record<string, unknown>; baseVersion: number; keepReplaced?: boolean }) =>
      fetchApi<{ version: number; hasDraft: boolean }>(`${base}/${id}/draft`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),

    publish: (id: string, baseVersion?: number) =>
      fetchApi<{ page: Page }>(`${base}/${id}/publish`, {
        method: 'POST',
        body: JSON.stringify({ baseVersion }),
      }),

    discardDraft: (id: string, baseVersion?: number) =>
      fetchApi<{ version: number }>(`${base}/${id}/discard-draft`, {
        method: 'POST',
        body: JSON.stringify({ baseVersion }),
      }),

    revisions: (id: string) =>
      fetchApi<{ revisions: PageRevisionSummary[] }>(`${base}/${id}/revisions`),

    storeRevision: (id: string, contentJson: Record<string, unknown>) =>
      fetchApi<{ message: string }>(`${base}/${id}/revisions`, {
        method: 'POST',
        body: JSON.stringify({ contentJson }),
      }),

    restoreRevision: (id: string, revisionId: string, baseVersion?: number) =>
      fetchApi<{ version: number; replacedRevisionId: string | null }>(`${base}/${id}/revisions/${revisionId}/restore`, {
        method: 'POST',
        body: JSON.stringify({ baseVersion }),
      }),

    /** The draft, or a revision, rendered like the public page */
    previewUrl: (id: string, revisionId?: string, viewer?: string, example?: string) => {
      const query = new URLSearchParams();
      if (revisionId) query.set('revision', revisionId);
      if (viewer && viewer !== 'self') query.set('viewer', viewer);
      if (example) query.set('example', example);
      return `${API_BASE_URL}${base}/${id}/preview${query.size ? `?${query}` : ''}`;
    },
  };
}
