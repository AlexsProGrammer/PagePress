import { z } from 'zod';
import { colorRef } from '@pagepress/types';
import { defineBlock, type ViewProps } from '../define.js';
import { scalar, textProp } from '../values.js';

/** What the server says the form offers, with the choices of the visitor */
export interface FilterData {
  terms: Array<{ id: string; name: string }>;
  term: string;
  range?: { field: string; label: string; min: string; max: string };
  sorts: Array<{ value: string; label: string }>;
  sort: string;
}

function View({ props, attrs, overlay, data }: ViewProps & { data?: unknown }) {
  const form = (data ?? { terms: [], term: '', sorts: [], sort: '' }) as FilterData;
  return (
    <div {...attrs}>
      {overlay}
      <form className="pp-filter" method="get">
        {form.terms.length > 0 && (
          <label>Category
            <select name="term" defaultValue={form.term}>
              <option value="">All</option>
              {form.terms.map((term) => <option key={term.id} value={term.id}>{term.name}</option>)}
            </select>
          </label>
        )}
        {form.range && (
          <>
            <label>{form.range.label} from<input type="number" step="any" name={`min_${form.range.field}`} defaultValue={form.range.min} /></label>
            <label>{form.range.label} to<input type="number" step="any" name={`max_${form.range.field}`} defaultValue={form.range.max} /></label>
          </>
        )}
        {form.sorts.length > 0 && (
          <label>Sort by
            <select name="sort" defaultValue={form.sort}>
              <option value="">Default</option>
              {form.sorts.map((sort) => <option key={sort.value} value={sort.value}>{sort.label}</option>)}
            </select>
          </label>
        )}
        <button type="submit">{textProp(props.buttonLabel, 'Apply') || 'Apply'}</button>
      </form>
    </div>
  );
}

export const QueryFilter = defineBlock({
  name: 'QueryFilter',
  version: 1,
  label: 'Filter',
  icon: 'Filter',
  category: 'advanced',
  palette: { id: 'query-filter', description: 'Lets visitors filter and sort a loop' },
  defaults: {
    type: 'post', showTerms: true, rangeField: '', sortFields: '', buttonLabel: 'Apply',
    className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined,
  },
  schema: z.object({ type: scalar, rangeField: scalar, sortFields: scalar, buttonLabel: scalar }),
  controls: {
    type: { type: 'text', label: 'Content type' },
    showTerms: { type: 'switch', label: 'Categories', fallback: true },
    rangeField: { type: 'text', label: 'Number field for a range', placeholder: 'price' },
    sortFields: { type: 'text', label: 'Fields to sort by', placeholder: 'title, price' },
    buttonLabel: { type: 'text', label: 'Button text' },
  },
  accepts: false,
  css: () => ({
    root: {},
    parts: {
      ' form': { 'display': 'flex', 'flex-wrap': 'wrap', 'align-items': 'flex-end', 'gap': '12px' },
      ' label': { 'display': 'flex', 'flex-direction': 'column', 'gap': '4px', 'font-size': '14px' },
      ' input, select': { 'padding': '6px 10px', 'border-width': '1px', 'border-radius': '6px', 'max-width': '12rem' },
      ' button': { 'padding': '7px 16px', 'border-radius': '6px', 'background-color': colorRef('primary'), 'color': '#ffffff', 'cursor': 'pointer' },
    },
  }),
  load: async (props, ctx) => ctx.source?.('queryFilter', props),
  View,
});
