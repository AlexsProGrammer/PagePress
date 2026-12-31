// The time zone of the site, or the one of the browser for who may not read the settings

import { useQuery } from '@tanstack/react-query';
import { api } from '@/api';
import { useCan } from './useCan';

export function useTimeZone(): string {
  const canRead = useCan('settings.read');
  const { data } = useQuery({ queryKey: ['settings', 'timezone'], queryFn: () => api.settings.get(), enabled: canRead });
  return data?.settings.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
}
