// PagePress v0.0.43 - 2026-12-31
// The search, filters, sorting and page number of a list live in the address,
// so that links, reloading and "Back" keep them

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useDebounced } from './useDebounced';

export const SEARCH_DELAY_MS = 250;

export function useListParams() {
  const [params, setParams] = useSearchParams();

  /** An empty value removes the parameter. Any change but the page number goes back to the first page */
  // The router's setter changes with every address, so it is kept aside to give `set` one identity
  const setter = useRef(setParams);
  useEffect(() => { setter.current = setParams; });
  const set = useCallback((changes: Record<string, string | null>, replace = false) => {
    setter.current((current) => {
      const next = new URLSearchParams(current);
      if (!('page' in changes)) next.delete('page');
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      return next;
    }, { replace });
  }, []);

  const search = params.get('search') ?? '';
  const [text, setText] = useState(search);
  // The address changed from outside, by "Back" or a search result
  const [seen, setSeen] = useState(search);
  if (seen !== search) {
    setSeen(search);
    if (text.trim() !== search) setText(search);
  }
  const debounced = useDebounced(text, SEARCH_DELAY_MS);
  useEffect(() => {
    // Typing replaces the entry: "Back" should not undo it letter by letter
    if (debounced === text && debounced.trim() !== search) set({ search: debounced.trim() }, true);
    // Only a finished word is written; an outside change of the address must not be undone here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  return {
    params,
    set,
    /** What the list is asked for */
    search,
    /** What the search field shows */
    text,
    setText,
    page: Math.max(1, Number(params.get('page')) || 1),
    get: (key: string, fallback = 'all') => params.get(key) ?? fallback,
  };
}
