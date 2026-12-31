// API: the translations of pages, entries, menus, global elements and terms

import type { TranslatableKind, Translation } from '@pagepress/types';
import { fetchApi } from './client';

export interface Language {
  /** Empty for the main language */
  locale: string;
  tag: string;
  name: string;
}

const path = (kind: TranslatableKind, id: string) => `/translations/${kind}/${encodeURIComponent(id)}`;

export const translationsApi = {
  languages: () => fetchApi<{ languages: Language[] }>('/translations/languages'),
  list: (kind: TranslatableKind, id: string) => fetchApi<{ translations: Translation[] }>(path(kind, id)),
  create: (kind: TranslatableKind, id: string, locale: string) =>
    fetchApi<{ id: string }>(path(kind, id), { method: 'POST', body: JSON.stringify({ locale }) }),
  markUpToDate: (kind: TranslatableKind, id: string) => fetchApi<{ message: string }>(`${path(kind, id)}/up-to-date`, { method: 'POST' }),
};
