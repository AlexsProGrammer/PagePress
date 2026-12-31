// PagePress v0.0.43 - 2026-12-31
// API: media

import { fetchApi, sendForm, ApiError } from './client';
import type { MediaFolder, MediaItem, MediaListParams, MediaListResponse, MediaUpdate, MediaUsage } from './types';

/**
 * Media endpoints
 */
export const mediaApi = {
  /** A page of files, with the total of all files that match */
  list: (params: MediaListParams = {}) => {
    const searchParams = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === '' || value === false) continue;
      searchParams.set(key, value === true ? 'true' : String(value));
    }
    const query = searchParams.toString();
    return fetchApi<MediaListResponse>(`/media${query ? `?${query}` : ''}`);
  },

  get: (id: string) => fetchApi<{ media: MediaItem }>(`/media/${id}`),

  /** Upload one file. The title, alternative text and folder are sent before the file */
  upload: (
    file: File,
    fields: { title?: string; altText?: string; folderId?: string } = {},
    onProgress?: (fraction: number) => void,
  ) => {
    const formData = new FormData();
    for (const [name, value] of Object.entries(fields)) {
      if (value) formData.append(name, value);
    }
    formData.append('file', file);
    return sendForm<{ media: MediaItem }>('POST', '/media', formData, onProgress);
  },

  /** A new file under the address of this one. It must be of the same type */
  replace: (id: string, file: File, onProgress?: (fraction: number) => void) => {
    const formData = new FormData();
    formData.append('file', file);
    return sendForm<{ media: MediaItem }>('POST', `/media/${id}/replace`, formData, onProgress);
  },

  update: (id: string, changes: MediaUpdate) =>
    fetchApi<{ media: MediaItem }>(`/media/${id}`, {
      method: 'PUT',
      body: JSON.stringify(changes),
    }),

  /** Where the file is used. Empty for a file nothing links to */
  usage: (id: string) => fetchApi<{ usage: MediaUsage[] }>(`/media/${id}/usage`),

  /** Deletes a file. Used files are refused unless `force` is set */
  delete: (id: string, force = false) =>
    fetchApi<{ message: string }>(`/media/${id}${force ? '?force=true' : ''}`, {
      method: 'DELETE',
    }),

  folders: () => fetchApi<{ folders: MediaFolder[] }>('/media/folders'),

  createFolder: (name: string) =>
    fetchApi<{ folder: { id: string; name: string } }>('/media/folders', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),

  renameFolder: (id: string, name: string) =>
    fetchApi<{ folder: { id: string; name: string } }>(`/media/folders/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ name }),
    }),

  deleteFolder: (id: string) =>
    fetchApi<{ message: string }>(`/media/folders/${id}`, { method: 'DELETE' }),
};

/** Sent with 409 when a file is still used: the places are listed in `details.usage` */
export function usageFromError(error: unknown): MediaUsage[] {
  if (!(error instanceof ApiError)) return [];
  const details = error.data?.details as { usage?: MediaUsage[] } | undefined;
  return details?.usage ?? [];
}
