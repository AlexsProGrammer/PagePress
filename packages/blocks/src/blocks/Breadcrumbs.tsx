// The way from the homepage to this page. The server builds it from the parent pages, the content type
// and the categories, and puts the same into the structured data of the document

import { z } from 'zod';
import type { Crumb } from '@pagepress/types';
import { defineBlock, type ViewProps } from '../define.js';
import { safeUrl } from '../safety.js';
import { scalar, textProp } from '../values.js';

export interface BreadcrumbsData {
  items: Crumb[];
}

function View({ props, attrs, overlay, data, env }: ViewProps & { data?: unknown }) {
  const items = (data as BreadcrumbsData | undefined)?.items ?? [];
  const own = textProp(props.homeLabel, 'Home') || 'Home';
  const home = own === 'Home' ? env.text?.('Home') ?? own : own;
  const separator = textProp(props.separator, '/') || '/';
  return (
    <div {...attrs}>
      {overlay}
      {items.length > 0 && (
        <nav aria-label="Breadcrumb">
          <ol>
            {items.map((item, index) => {
              const label = index === 0 ? home : item.label;
              const url = safeUrl(item.url);
              const last = index === items.length - 1;
              return (
                <li key={index}>
                  {index > 0 && <span className="pp-crumb-separator" aria-hidden="true">{separator}</span>}
                  {last ? <span aria-current="page">{label}</span> : url ? <a href={url}>{label}</a> : <span>{label}</span>}
                </li>
              );
            })}
          </ol>
        </nav>
      )}
    </div>
  );
}

export const Breadcrumbs = defineBlock({
  name: 'Breadcrumbs',
  version: 1,
  label: 'Breadcrumbs',
  icon: 'ChevronRight',
  category: 'advanced',
  palette: { id: 'breadcrumbs', description: 'The way from the homepage to this page' },
  defaults: { homeLabel: 'Home', separator: '/', className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined },
  schema: z.object({ homeLabel: scalar, separator: scalar }),
  controls: {
    homeLabel: { type: 'text', label: 'Name of the homepage' },
    separator: { type: 'text', label: 'Separator' },
  },
  accepts: false,
  css: () => ({
    root: {},
    parts: {
      ' ol': { 'display': 'flex', 'flex-wrap': 'wrap', 'gap': '8px', 'list-style': 'none', 'margin': '0', 'padding': '0', 'font-size': '14px' },
      ' li': { 'display': 'flex', 'gap': '8px' },
      ' a': { 'text-decoration': 'underline', 'color': 'inherit' },
    },
  }),
  load: async (props, ctx) => ctx.source?.('breadcrumbs', props),
  View,
});
