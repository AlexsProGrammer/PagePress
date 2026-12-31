// PagePress v0.0.33 - 2026-12-30
// BindingControl — state and notice for a settings field that can be bound to dynamic data

import { useCallback } from 'react';
import type { DynamicBinding, DynamicBindings } from '@pagepress/types';
import { t } from '@/i18n';

/**
 * The binding of one prop of a block, and how to change it. The settings panel shows the notice
 * instead of the input while the prop is bound
 */
export function useBindingControl<P extends { dynamicBindings?: DynamicBindings }>(
  props: P,
  setProp: (cb: (p: P) => void) => void,
  prop: string,
) {
  const binding = props.dynamicBindings?.[prop];

  const onBindingChange = useCallback(
    (next: DynamicBinding | undefined) => {
      setProp((p) => {
        if (!p.dynamicBindings) p.dynamicBindings = {};
        if (next) {
          p.dynamicBindings[prop] = next;
        } else {
          delete p.dynamicBindings[prop];
        }
      });
    },
    [prop, setProp],
  );

  return { binding, onBindingChange };
}

/** Replaces an input while the value comes from dynamic data */
export function BoundValueNotice({ binding }: { binding: DynamicBinding }) {
  return (
    <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3">
      <p className="text-xs text-amber-600 dark:text-amber-400">
        {t('Bound to')}{' '}<span className="font-mono font-medium">{binding.field}</span>
      </p>
      {binding.fallback && (
        <p className="text-[10px] text-muted-foreground mt-1">{t('Fallback: {{fallback}}', { fallback: binding.fallback })}</p>
      )}
    </div>
  );
}
