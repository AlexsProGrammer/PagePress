// The list of quotes. `load` runs on the server; the builder shows the placeholder instead

import type { createElement as CreateElement } from 'react';
import type { z as Zod } from 'zod';
import type { BlockDefinition } from '@pagepress/blocks';

export interface Quote {
  id: number;
  name: string;
  quote: string;
}

export function testimonialsBlock(
  createElement: typeof CreateElement,
  z: typeof Zod,
  load?: (limit: number) => Promise<Quote[]>,
): BlockDefinition {
  return {
    name: 'testimonials/list',
    version: 1,
    label: 'Testimonials',
    icon: 'quote',
    category: 'basic',
    palette: { id: 'testimonials-list', description: 'The collected quotes' },
    defaults: { limit: 3 },
    schema: z.object({ limit: z.number().int().min(1).max(20).optional() }),
    controls: { limit: { type: 'number', label: 'Quotes', min: 1, max: 20, step: 1 } },
    accepts: false,
    css: () => ({ root: {} }),
    ...(load && { load: (props) => load(Number(props.limit ?? 3)) }),
    View: ({ attrs, overlay, data }) => createElement(
      'div', attrs, overlay,
      data
        ? (data as Quote[]).map((quote) => createElement(
            'blockquote', { key: quote.id, className: 'pp-testimonial' },
            createElement('p', null, quote.quote),
            createElement('cite', null, quote.name),
          ))
        : 'The testimonials appear on the page',
    ),
  };
}
