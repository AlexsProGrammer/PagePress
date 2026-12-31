import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** Invalidate this after saving the settings */
export const SITE_NAME_KEY = ['site-name'] as const;

export function useSiteName(): string {
  const { data } = useQuery({
    queryKey: SITE_NAME_KEY,
    queryFn: async () => (await api.settings.getPublic()).settings.siteTitle,
  });
  return data || 'PagePress';
}
