// PagePress v0.0.43 - 2026-12-31
// API: settings

import { fetchApi } from './client';
import type { ResetPreview, ResetResult, ResetScope, SettingsResponse } from './types';
import type { SettingsUpdate } from '@pagepress/types';

/**
 * Settings endpoints
 */
export const settingsApi = {
  /**
   * Get current settings (admin)
   */
  get: () => fetchApi<SettingsResponse>('/settings'),

  /**
   * Get public settings (no auth required)
   */
  getPublic: () => fetchApi<SettingsResponse>('/settings/public'),

  /**
   * Update settings
   */
  update: (data: SettingsUpdate) =>
    fetchApi<SettingsResponse>('/settings', {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  /**
   * Resets (super admin only). Each one makes a backup first, and the name of the site is needed to confirm
   */
  reset: {
    /** What the reset would delete, with the numbers. Changes nothing */
    preview: (scope: ResetScope) => fetchApi<ResetPreview>(`/settings/reset/${scope}`),

    /** Make the backup, then reset. The name must be the site name exactly */
    run: (scope: ResetScope, confirm: string) =>
      fetchApi<ResetResult>(`/settings/reset/${scope}`, {
        method: 'POST',
        body: JSON.stringify({ confirm }),
      }),
  },
};
