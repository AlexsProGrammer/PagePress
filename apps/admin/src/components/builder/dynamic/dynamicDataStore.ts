// PagePress v0.0.33 - 2026-12-30
// Dynamic data store — the values the canvas shows: the open page locally, the rest from the server

import { DYNAMIC_DATA_FIELDS, type DynamicDataField } from '@pagepress/types';
import type { ContentItem } from '@pagepress/plugin-sdk';
import { create } from 'zustand';
import { api } from '@/api';
import { fieldValueFrom } from './canvas';
import { t } from '@/i18n';

/** The page open in the builder. Its title and slug are used as they are typed, before they are saved */
export interface BuilderPage {
  id: string;
  title: string;
  slug: string;
  isHomepage: boolean;
}

interface DynamicDataState {
  /** Resolved field values from the server (e.g. { 'site.title': 'My Site' }) */
  resolvedValues: Record<string, string>;
  /** Whether the store is currently fetching */
  isLoading: boolean;
  /** Last error message */
  error: string | null;
  /** The page open in the builder, or null */
  page: BuilderPage | null;
  /** The entry that stands for the current one: the open entry, or the example chosen for a template */
  exampleId: string | null;
  item: ContentItem | null;

  /** Choose the example entry. Null for none */
  setExample: (id: string | null) => Promise<void>;
  /** Set the page open in the builder. Null when the builder closes */
  setPage: (page: BuilderPage | null) => void;
  /** Resolve specific fields from the API */
  resolveFields: (fields: DynamicDataField[]) => Promise<Record<string, string>>;
  /** Resolve all standard fields */
  resolveAll: () => Promise<void>;
  /** The current value of a field: the open page's own values first, then the server's */
  fieldValue: (field: DynamicDataField) => string;
  /** Clear cache */
  clear: () => void;
}

export const useDynamicDataStore = create<DynamicDataState>((set, get) => ({
  resolvedValues: {},
  isLoading: false,
  error: null,
  page: null,
  exampleId: null,
  item: null,

  setPage: (page) => set(page ? { page } : { page, exampleId: null, item: null }),

  setExample: async (id) => {
    set({ exampleId: id, item: null });
    if (!id) return;
    try {
      const { item } = await api.query.item({ entryId: id });
      if (get().exampleId === id) set({ item });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : t('Failed to load the example entry') });
    }
  },

  resolveFields: async (fields) => {
    if (fields.length === 0) return {};

    set({ isLoading: true, error: null });
    try {
      const { page } = get();
      const resolved = await api.dynamicData.resolve(fields, { pageId: page?.id });

      set((state) => ({
        resolvedValues: { ...state.resolvedValues, ...resolved.resolved },
        isLoading: false,
      }));

      return resolved.resolved;
    } catch (err) {
      const message = err instanceof Error ? err.message : t('Failed to resolve dynamic data');
      set({ isLoading: false, error: message });
      return {};
    }
  },

  resolveAll: async () => {
    await get().resolveFields([...DYNAMIC_DATA_FIELDS]);
  },

  fieldValue: (field) => {
    const { page, resolvedValues } = get();
    return fieldValueFrom(page, resolvedValues, field);
  },

  clear: () => set({ resolvedValues: {}, error: null }),
}));
