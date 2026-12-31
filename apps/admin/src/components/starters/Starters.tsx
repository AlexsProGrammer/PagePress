// Choosing a starter layout: cards with a preview, and the fields it asks for

import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import { STARTER_VARIABLE_LABELS, type StarterKind, type StarterSummary } from '@pagepress/types';
import { api } from '@/api';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const SCALE = 0.2;

export function useStarters(kind: StarterKind) {
  const query = useQuery({ queryKey: ['starters'], queryFn: async () => (await api.starters.list()).starters, staleTime: Infinity, retry: false });
  return { ...query, data: query.data?.filter((starter) => starter.kind === kind) };
}

export function StarterPreview({ id, name }: { id: string; name: string }) {
  return (
    <div className="h-28 overflow-hidden rounded-md border bg-white" aria-hidden="true">
      {/* No allow-scripts: nothing runs in a preview */}
      <iframe
        title={`Preview of ${name}`}
        src={api.starters.previewUrl(id)}
        sandbox="allow-same-origin"
        loading="lazy"
        tabIndex={-1}
        className="pointer-events-none origin-top-left border-0"
        style={{ width: `${100 / SCALE}%`, height: `${100 / SCALE}%`, transform: `scale(${SCALE})` }}
      />
    </div>
  );
}

/** One choice of a group of radio buttons */
export function StarterOption({ name, value, checked, label, hint, previewId, onSelect }: {
  name: string; value: string; checked: boolean; label: string; hint: string; previewId?: string; onSelect: () => void;
}) {
  return (
    <label className="flex cursor-pointer flex-col gap-2 rounded-lg border p-3 has-checked:border-primary has-checked:bg-muted">
      {previewId && <StarterPreview id={previewId} name={label} />}
      <span className="flex gap-2">
        <input type="radio" name={name} value={value} checked={checked} onChange={onSelect} className="mt-1" />
        <span>
          <span className="block text-sm font-medium">{label}</span>
          <span className="block text-xs text-muted-foreground">{hint}</span>
        </span>
      </span>
    </label>
  );
}

export function VariableFields({ starter, values, onChange, omit = [] }: {
  starter: Pick<StarterSummary, 'variables'> | undefined;
  values: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
  omit?: string[];
}) {
  const prefix = useId();
  return (
    <>
      {starter?.variables.filter((name) => !omit.includes(name)).map((name) => (
        <div key={name} className="space-y-1">
          <Label htmlFor={`${prefix}-${name}`}>{STARTER_VARIABLE_LABELS[name] ?? name}</Label>
          <Input id={`${prefix}-${name}`} value={values[name] ?? ''} maxLength={200} onChange={(e) => onChange({ ...values, [name]: e.target.value })} />
        </div>
      ))}
    </>
  );
}
