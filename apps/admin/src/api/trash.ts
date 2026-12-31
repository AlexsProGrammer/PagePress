// PagePress v0.0.43 - 2026-12-31
// API: trash

import { useQuery } from '@tanstack/react-query';
import type { TrashItem, TrashRef } from '@pagepress/types';
import { fetchApi } from './client';

export const trashApi = {
  list: (signal?: AbortSignal) => fetchApi<{ items: TrashItem[] }>('/trash', { signal }),
  restore: (items: TrashRef[]) =>
    fetchApi<{ restored: number }>('/trash/restore', { method: 'POST', body: JSON.stringify({ items }) }),
  purge: (items: TrashRef[]) =>
    fetchApi<{ purged: number }>('/trash/purge', { method: 'POST', body: JSON.stringify({ items }) }),
};

export function useTrash() {
  return useQuery({ queryKey: ['trash'], queryFn: ({ signal }) => trashApi.list(signal) });
}
