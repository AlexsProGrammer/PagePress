// PagePress v0.0.43 - 2026-12-31
// API: backups

import { API_BASE_URL, fetchApi } from './client';
import type { BackupFile, BackupListResponse } from './types';

/**
 * Backups (super admin only). A backup holds password hashes and personal data
 */
export const backupsApi = {
  list: () => fetchApi<BackupListResponse>('/backups'),

  create: () => fetchApi<{ backup: BackupFile }>('/backups', { method: 'POST' }),

  remove: (name: string) =>
    fetchApi<{ message: string }>(`/backups/${encodeURIComponent(name)}`, { method: 'DELETE' }),

  /** A link that downloads the file. The session cookie is sent with it, as the page is on the same site */
  downloadUrl: (name: string) => `${API_BASE_URL}/backups/${encodeURIComponent(name)}`,
};
