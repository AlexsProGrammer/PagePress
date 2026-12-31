import { z } from 'zod';
import { colorRef } from '@pagepress/types';
import { defineBlock, type ViewProps } from '../define.js';
import { scalar, textProp } from '../values.js';

function View({ props, attrs, overlay }: ViewProps) {
  const label = textProp(props.buttonLabel, 'Search') || 'Search';
  return (
    <div {...attrs}>
      {overlay}
      <form role="search" action="/search" method="get">
        <input type="search" name="q" aria-label={label} placeholder={textProp(props.placeholder, 'Search the site')} maxLength={200} />
        <button type="submit">{label}</button>
      </form>
    </div>
  );
}

export const SiteSearch = defineBlock({
  name: 'SiteSearch',
  version: 1,
  label: 'Search',
  icon: 'Search',
  category: 'advanced',
  palette: { id: 'site-search', description: 'A search field for the site' },
  defaults: { placeholder: 'Search the site', buttonLabel: 'Search', className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined },
  schema: z.object({ placeholder: scalar, buttonLabel: scalar }),
  controls: {
    placeholder: { type: 'text', label: 'Placeholder' },
    buttonLabel: { type: 'text', label: 'Button text' },
  },
  accepts: false,
  css: () => ({
    root: {},
    parts: {
      ' form': { 'display': 'flex', 'gap': '8px' },
      ' input': { 'flex': '1', 'min-width': '0', 'padding': '8px 12px', 'border-width': '1px', 'border-radius': '6px' },
      ' button': { 'padding': '8px 16px', 'border-radius': '6px', 'background-color': colorRef('primary'), 'color': '#ffffff', 'cursor': 'pointer' },
    },
  }),
  View,
});
