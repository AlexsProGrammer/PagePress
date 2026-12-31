// PagePress v0.0.33 - 2026-12-30
// useBoundProps — the props of a block with its dynamic bindings applied, as the public page shows them

import { useContext, useEffect, useMemo } from 'react';
import { itemValue, type DynamicBindings, type DynamicDataField } from '@pagepress/types';
import { ItemContext } from './itemContext';
import { useDynamicDataStore } from './dynamicDataStore';
import { bindProps, fieldValueFrom } from './canvas';

/**
 * Applies the bindings of a block to its props. Values that are not known yet are fetched once
 */
export function useBoundProps<P extends object>(props: P, bindings: DynamicBindings | undefined): P {
  const resolveFields = useDynamicDataStore((s) => s.resolveFields);
  const resolvedValues = useDynamicDataStore((s) => s.resolvedValues);
  const page = useDynamicDataStore((s) => s.page);
  const example = useDynamicDataStore((s) => s.item);
  // Inside a loop its entry, else the example entry
  const item = useContext(ItemContext) ?? example;

  // Only server values are fetched; the page's own title and slug are local
  const missing = useMemo(() => {
    if (!bindings) return [];
    const fields = Object.values(bindings).map((binding) => binding.field);
    return [...new Set(fields)].filter((field) => !(field in resolvedValues) && field !== 'page.title' && field !== 'page.slug' && !field.startsWith('item.'));
  }, [bindings, resolvedValues]);

  useEffect(() => {
    if (missing.length > 0) void resolveFields(missing as DynamicDataField[]);
  }, [missing, resolveFields]);

  // Recomputed when the page or a fetched value changes
  return useMemo(
    () => bindProps(props, bindings, (field) => (field.startsWith('item.')
      ? (item ? itemValue(item, field.slice(5)) : '')
      : fieldValueFrom(page, resolvedValues, field))),
    [props, bindings, page, resolvedValues, item],
  );
}
