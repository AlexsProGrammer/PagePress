// The languages of the site, and whether there is more than one

import { useQuery } from '@tanstack/react-query';
import { api } from '@/api';

export function useLanguages() {
  const { data } = useQuery({ queryKey: ['languages'], queryFn: async () => (await api.translations.languages()).languages, staleTime: 30_000 });
  const languages = data ?? [];
  return { languages, multilingual: languages.length > 1 };
}
