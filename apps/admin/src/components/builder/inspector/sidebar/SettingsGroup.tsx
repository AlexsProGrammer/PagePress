// A group of settings that folds, with a dot when it contains changes

import { useId, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, RotateCcw } from 'lucide-react';
import { create } from 'zustand';
import { Button } from '@/components/ui/button';
import { t } from '@/i18n';

/** Which groups are open, the same for every element */
const useOpenGroups = create<{ open: Record<string, boolean>; toggle: (id: string, value: boolean) => void }>((set) => ({
  open: {},
  toggle: (id, value) => set((state) => ({ open: { ...state.open, [id]: value } })),
}));

/** A value that is set for what is shown, and where it comes from */
export interface SetValue {
  label: string;
  value: string;
  origin: string;
  /** Only values of the edited layer can be taken back */
  reset?: () => void;
}

interface SettingsGroupProps {
  title: string;
  defaultOpen?: boolean;
  /** Open whatever the user chose, as the search wants to show it */
  forceOpen?: boolean;
  changed?: boolean;
  values?: SetValue[];
  children: ReactNode;
}

export function SettingsGroup({ title, defaultOpen = false, forceOpen, changed, values = [], children }: SettingsGroupProps) {
  const id = useId();
  const chosen = useOpenGroups((s) => s.open[title]);
  const toggle = useOpenGroups((s) => s.toggle);
  const open = forceOpen || (chosen ?? defaultOpen);

  return (
    <section className="rounded-md border" aria-label={title}>
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => toggle(title, !open)}
          className="flex w-full items-center gap-2 px-3 py-2 text-sm font-medium hover:bg-muted/50"
        >
          {open ? <ChevronDown className="size-4" aria-hidden="true" /> : <ChevronRight className="size-4" aria-hidden="true" />}
          {title}
          {changed && <span role="img" aria-label={t('Has changes')} title={t('Has changes')} className="ml-auto size-2 rounded-full bg-blue-600" />}
        </button>
      </h3>
      {/* Only an open group is built: an element has many settings */}
      {open && (
        <div id={id} className="space-y-4 border-t p-3">
          {children}
          {values.length > 0 && (
            <ul aria-label={t('Values of {{title}}', { title: title })} className="space-y-1 border-t pt-2 text-xs">
              {values.map((item) => (
                <li key={item.label} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate" title={`${item.label}: ${item.value}`}>
                    {item.label}: <span className="font-mono">{item.value}</span>
                  </span>
                  <span className="shrink-0 text-muted-foreground">{item.origin}</span>
                  {item.reset ? (
                    <Button variant="ghost" size="icon" className="size-5 shrink-0" aria-label={t('Reset {{label}}', { label: item.label })} onClick={item.reset}>
                      <RotateCcw className="size-3" aria-hidden="true" />
                    </Button>
                  ) : <span className="size-5 shrink-0" />}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
