// The starter layouts of one kind

import { useQuery } from '@tanstack/react-query';
import type { StarterKind } from '@pagepress/types';
import { api } from '@/api';

export function useStarters(kind: StarterKind) {
  const query = useQuery({ queryKey: ['starters'], queryFn: async () => (await api.starters.list()).starters, staleTime: Infinity, retry: false });
  return { ...query, data: query.data?.filter((starter) => starter.kind === kind) };
}
