// PagePress v0.0.35 - 2026-12-30
// Data of the media library, shared by the library page and the picker. Changes refresh every list

import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type MediaListParams } from '@/lib/api';
import { useCallback } from 'react';

export const mediaKeys = {
  all: ['media'] as const,
  list: (params: MediaListParams) => ['media', 'list', params] as const,
  folders: ['media', 'folders'] as const,
  usage: (id: string) => ['media', 'usage', id] as const,
};

export function useMediaList(params: MediaListParams) {
  return useQuery({
    queryKey: mediaKeys.list(params),
    queryFn: () => api.media.list(params),
    placeholderData: keepPreviousData,
  });
}

export function useMediaFolders() {
  return useQuery({
    queryKey: mediaKeys.folders,
    queryFn: async () => (await api.media.folders()).folders,
  });
}

export function useMediaUsage(id: string | null) {
  return useQuery({
    queryKey: mediaKeys.usage(id ?? ''),
    queryFn: async () => (await api.media.usage(id!)).usage,
    enabled: id !== null,
  });
}

/** Call after any change to files or folders */
export function useRefreshMedia(): () => Promise<void> {
  const client = useQueryClient();
  return useCallback(async () => {
    await client.invalidateQueries({ queryKey: mediaKeys.all });
  }, [client]);
}
