import { z } from 'zod';
import { defineBlock } from '../define.js';
import { ALIGN, JUSTIFY, decls, flag, length, margins, paddings, pick, scalar, sides, value } from '../values.js';
import { DivView } from './containers.js';

export const Row = defineBlock({
  name: 'Row',
  version: 1,
  label: 'Row',
  icon: 'Columns',
  category: 'layout',
  palette: { id: 'row', description: 'Horizontal flex container' },
  defaults: {
    gap: '16px',
    justifyContent: 'start',
    alignItems: 'stretch',
    wrap: true,
    padding: '0px',
    margin: '0px',
    backgroundColor: 'transparent',
    className: '',
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  schema: z.object({
    gap: scalar, justifyContent: scalar, alignItems: scalar, wrap: flag, ...paddings, ...margins,
    backgroundColor: scalar, className: scalar,
  }),
  controls: {
    gap: { type: 'unit', label: 'Gap', fallback: '16px', units: ['px', 'rem', '%'] },
    justifyContent: {
      type: 'select', label: 'Justify Content', fallback: 'start',
      options: [
        { value: 'start', label: 'Start' }, { value: 'center', label: 'Center' }, { value: 'end', label: 'End' },
        { value: 'between', label: 'Space Between' }, { value: 'around', label: 'Space Around' }, { value: 'evenly', label: 'Space Evenly' },
      ],
    },
    alignItems: {
      type: 'select', label: 'Align Items', fallback: 'stretch',
      options: [
        { value: 'start', label: 'Start' }, { value: 'center', label: 'Center' }, { value: 'end', label: 'End' },
        { value: 'stretch', label: 'Stretch' }, { value: 'baseline', label: 'Baseline' },
      ],
    },
    wrap: { type: 'switch', label: 'Wrap Items', fallback: true },
    className: { type: 'text', label: 'Custom Classes', placeholder: 'Enter Tailwind classes...' },
  },
  accepts: true,
  css: (props) => ({
    root: decls({
      'position': 'relative',
      'display': 'flex',
      'flex-direction': 'row',
      'width': '100%',
      'min-height': '50px',
      'justify-content': pick(JUSTIFY, props.justifyContent, 'start'),
      'align-items': pick(ALIGN, props.alignItems, 'stretch'),
      'flex-wrap': props.wrap === false ? 'nowrap' : 'wrap',
      'gap': length(props.gap ?? '16px'),
      ...sides('margin', props, '0px'),
      ...sides('padding', props, '0px'),
      'background-color': value(props.backgroundColor) ?? 'transparent',
    }),
  }),
  View: DivView,
});
