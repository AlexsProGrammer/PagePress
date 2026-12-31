import { z } from 'zod';
import { defineBlock } from '../define.js';
import { ALIGN, decls, length, paddings, pick, scalar, sides, value } from '../values.js';
import { DivView } from './containers.js';

export const Column = defineBlock({
  name: 'Column',
  version: 1,
  label: 'Column',
  icon: 'Rows',
  category: 'layout',
  palette: { id: 'column', description: 'Flex column item' },
  defaults: {
    width: 'auto',
    minWidth: '0px',
    maxWidth: 'none',
    order: 0,
    alignSelf: 'auto',
    padding: '16px',
    backgroundColor: 'transparent',
    className: '',
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  schema: z.object({
    width: scalar, minWidth: scalar, maxWidth: scalar, order: scalar, alignSelf: scalar, ...paddings,
    backgroundColor: scalar, className: scalar,
  }),
  controls: {
    width: { type: 'unit', label: 'Width', fallback: 'auto', units: ['auto', 'px', '%', 'fr'] },
    minWidth: { type: 'unit', label: 'Min Width', fallback: '0px', units: ['px', '%', 'rem'] },
    maxWidth: { type: 'unit', label: 'Max Width', fallback: 'none', units: ['auto', 'px', '%', 'rem'], placeholder: 'none' },
    order: { type: 'number', label: 'Order', fallback: 0, min: -10, max: 10, step: 1 },
    alignSelf: {
      type: 'select', label: 'Align Self', fallback: 'auto',
      options: [
        { value: 'auto', label: 'Auto' }, { value: 'start', label: 'Start' }, { value: 'center', label: 'Center' },
        { value: 'end', label: 'End' }, { value: 'stretch', label: 'Stretch' },
      ],
    },
    className: { type: 'text', label: 'Custom Classes', placeholder: 'Enter Tailwind classes...' },
  },
  accepts: true,
  css: (props) => {
    const width = value(props.width) ?? 'auto';
    const fraction = width.endsWith('fr') ? String(parseFloat(width) || 1) : undefined;
    const fixed = width !== 'auto' && !fraction ? length(width) : undefined;
    const maxWidth = value(props.maxWidth) ?? 'none';
    return {
      root: decls({
        'position': 'relative',
        'flex-grow': fixed ? '0' : (fraction ?? '1'),
        'flex-shrink': fixed ? '0' : (fraction ?? '1'),
        'flex-basis': fixed ?? '0%',
        'width': fixed,
        'min-height': '50px',
        'min-width': length(props.minWidth ?? '0px'),
        'max-width': maxWidth === 'none' ? undefined : length(maxWidth),
        'order': value(props.order ?? 0),
        'align-self': pick(ALIGN, props.alignSelf, 'auto'),
        'background-color': value(props.backgroundColor) ?? 'transparent',
        ...sides('padding', props, '16px'),
      }),
    };
  },
  View: DivView,
});
