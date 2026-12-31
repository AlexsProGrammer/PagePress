import { z } from 'zod';
import { defineBlock } from '../define.js';
import { decls, margins, paddings, scalar, sides, value } from '../values.js';
import { BoxView } from './containers.js';

export const Div = defineBlock({
  name: 'Div',
  version: 1,
  label: 'Div',
  icon: 'Square',
  category: 'layout',
  palette: { id: 'div', description: 'Generic wrapper block' },
  defaults: {
    htmlTag: 'div',
    padding: '16px',
    margin: '0px',
    backgroundColor: 'transparent',
    className: '',
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  schema: z.object({ htmlTag: scalar, ...paddings, ...margins, backgroundColor: scalar, className: scalar }),
  controls: {
    htmlTag: { type: 'tag', label: 'HTML Tag', fallback: 'div' },
    padding: {
      type: 'unit', label: 'All Sides', group: 'Quick Padding', fallback: '16px', units: ['px', 'rem', '%'],
      onChange: (p) => {
        for (const side of ['Top', 'Right', 'Bottom', 'Left']) delete p[`padding${side}`];
      },
    },
    className: { type: 'text', label: 'Custom Classes (Tailwind)', placeholder: 'Enter Tailwind classes...' },
  },
  accepts: true,
  css: (props) => ({
    root: decls({
      'position': 'relative',
      'min-height': '30px',
      ...sides('margin', props, '0px'),
      ...sides('padding', props, '16px'),
      'background-color': value(props.backgroundColor) ?? 'transparent',
    }),
  }),
  View: BoxView,
});
