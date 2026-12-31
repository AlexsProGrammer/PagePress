// What a query loop shows: the type, filters, categories, order, number and pagination

import { useQuery } from '@tanstack/react-query';
import { loopQuerySchema, MAX_LOOP_ITEMS, QUERY_OPERATORS, type LoopQuery } from '@pagepress/types';
import type { Props } from '@pagepress/blocks';
import { api } from '@/api';
import { contentTypeKeys, useContentTypes } from '@/api/entries';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { itemSourcesOf, useLoopType } from '../dynamic/itemSources';
import { useDynamicDataStore } from '../dynamic/dynamicDataStore';
import type { SetProp } from './ControlRenderer';
import { t } from '@/i18n';

const SELECT = 'h-8 w-full rounded-md border bg-background px-2 text-xs';

const OPERATOR_LABELS: Record<typeof QUERY_OPERATORS[number], string> = {
  eq: 'is', ne: 'is not', gte: 'at least', lte: 'at most', contains: 'contains',
};

const SORT_OPTIONS = [
  { value: 'createdAt', label: t('Created') },
  { value: 'publishedAt', label: t('Published') },
  { value: 'updatedAt', label: t('Updated') },
  { value: 'title', label: t('Title') },
];

export function LoopSettings({ props, setProp }: { props: Props; setProp: SetProp }) {
  const query = loopQuerySchema.parse(props);
  const types = useContentTypes().data ?? [];
  const taxonomies = useQuery({
    queryKey: contentTypeKeys.taxonomies,
    queryFn: async () => (await api.contentTypes.taxonomies()).taxonomies,
  });
  const outerType = useLoopType(true);
  const exampleType = useDynamicDataStore((s) => s.item?.type);
  const type = types.find((one) => one.slug === query.type);
  // What a filter can take its value from: the entry around the loop
  const sources = itemSourcesOf(types, outerType ?? exampleType ?? '');

  const set = (change: Partial<LoopQuery>) => setProp((p) => { Object.assign(p, change); });
  const setFilter = (index: number, change: Partial<LoopQuery['filters'][number]>) =>
    set({ filters: query.filters.map((rule, i) => (i === index ? { ...rule, ...change } : rule)) });

  const check = (label: string, checked: boolean, onChange: (checked: boolean) => void) => (
    <label className="flex items-center gap-2 text-xs">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
  const select = (label: string, value: string, options: Array<{ value: string; label: string }>, onChange: (value: string) => void) => (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <select aria-label={label} className={SELECT} value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </div>
  );

  return (
    <div className="space-y-3">
      {select(t('Show'), query.source, [
        { value: 'type', label: t('Entries of a type') },
        { value: 'current', label: t('The current archive, category or search') },
      ], (source) => set({ source: source as LoopQuery['source'] }))}
      {query.source === 'type' && select(t('Content type'), query.type,
        types.map((one) => ({ value: one.slug, label: one.name })),
        (next) => set({ type: next, filters: [], sortBy: 'createdAt' }))}
      {select(t('Sort by'), query.sortBy,
        [...SORT_OPTIONS, ...(type?.fields.map((field) => ({ value: field.key, label: field.label })) ?? [])],
        (sortBy) => set({ sortBy }))}
      {select(t('Order'), query.sortOrder, [{ value: 'desc', label: t('Descending') }, { value: 'asc', label: t('Ascending') }],
        (sortOrder) => set({ sortOrder: sortOrder as LoopQuery['sortOrder'] }))}
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label className="text-xs" htmlFor="loop-limit">{t('Number')}</Label>
          <Input id="loop-limit" type="number" min={1} max={MAX_LOOP_ITEMS} className="h-8 text-xs" value={query.limit}
            onChange={(event) => set({ limit: Math.min(MAX_LOOP_ITEMS, Math.max(1, Math.round(Number(event.target.value)) || 1)) })} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs" htmlFor="loop-skip">{t('Skip')}</Label>
          <Input id="loop-skip" type="number" min={0} className="h-8 text-xs" value={query.skip}
            onChange={(event) => set({ skip: Math.max(0, Math.round(Number(event.target.value)) || 0) })} />
        </div>
      </div>
      {select(t('Pagination'), query.pagination, [
        { value: 'none', label: t('None') }, { value: 'numbers', label: t('Page numbers') }, { value: 'more', label: t('"Load more" button') },
      ], (pagination) => set({ pagination: pagination as LoopQuery['pagination'] }))}
      {check(t('Without the current entry'), query.excludeCurrent, (excludeCurrent) => set({ excludeCurrent }))}
      {check(t('Same category or tag as the current entry'), query.sameTerms, (sameTerms) => set({ sameTerms }))}
      {check(t('Only the member\'s own'), !!query.mine, (mine) => set({ mine }))}
      {check(t('Visitors can filter and sort it'), query.filterable, (filterable) => set({ filterable }))}

      {!!taxonomies.data?.some((taxonomy) => taxonomy.terms.length) && (
        <fieldset className="max-h-40 space-y-1 overflow-y-auto rounded-md border p-2">
          <legend className="px-1 text-xs font-medium">{t('Only these categories')}</legend>
          {taxonomies.data.flatMap((taxonomy) => taxonomy.terms.map((term) => (
            <div key={term.id}>
              {check(`${taxonomy.name}: ${term.name}`, query.terms.includes(term.id), (checked) =>
                set({ terms: checked ? [...query.terms, term.id] : query.terms.filter((id) => id !== term.id) }))}
            </div>
          )))}
        </fieldset>
      )}

      {!!type?.fields.length && (
        <fieldset className="space-y-2 rounded-md border p-2">
          <legend className="px-1 text-xs font-medium">{t('Filters')}</legend>
          {query.filters.map((rule, index) => (
            <div key={index} className="space-y-1 border-b pb-2 last:border-0">
              {select(t('Field'), rule.field, type.fields.map((field) => ({ value: field.key, label: field.label })),
                (field) => setFilter(index, { field }))}
              {select(t('Comparison'), rule.op, QUERY_OPERATORS.map((op) => ({ value: op, label: OPERATOR_LABELS[op] })),
                (op) => setFilter(index, { op: op as typeof rule.op }))}
              {select(t('Value from'), rule.valueFrom ?? '', [
                { value: '', label: t('The value below') },
                ...sources.map((source) => ({ value: source.field, label: t('Current entry: {{label}}', { label: source.label }) })),
              ], (valueFrom) => setFilter(index, { valueFrom: valueFrom || undefined }))}
              {!rule.valueFrom && (
                <Input aria-label={t('Value')} className="h-8 text-xs" value={rule.value} maxLength={300}
                  onChange={(event) => setFilter(index, { value: event.target.value })} />
              )}
              <Button variant="ghost" size="sm" onClick={() => set({ filters: query.filters.filter((_, i) => i !== index) })}>
                {t('Remove filter')}
              </Button>
            </div>
          ))}
          <Button variant="outline" size="sm" disabled={query.filters.length >= 10}
            onClick={() => set({ filters: [...query.filters, { field: type.fields[0]!.key, op: 'eq', value: '' }] })}>
            {t('Add filter')}
          </Button>
        </fieldset>
      )}
    </div>
  );
}
