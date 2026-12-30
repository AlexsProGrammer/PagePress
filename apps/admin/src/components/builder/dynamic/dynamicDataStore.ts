// PagePress v0.0.33 - 2026-12-30
// Dynamic data store — the values the canvas shows: the open page locally, the rest from the server

import { DYNAMIC_DATA_FIELDS, type DynamicDataField } from '@pagepress/types';
import { create } from 'zustand';
import { api } from '@/lib/api';
import { fieldValueFrom } from './canvas';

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

  setPage: (page) => set({ page }),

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
      const message = err instanceof Error ? err.message : 'Failed to resolve dynamic data';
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
