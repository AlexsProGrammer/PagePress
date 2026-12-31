import { z } from 'zod';
import { defineBlock, type ViewProps } from '../define.js';
import { decls, length, scalar, value } from '../values.js';

function View({ attrs, overlay }: ViewProps) {
  return <div {...attrs}>{overlay}<hr /></div>;
}

export const Divider = defineBlock({
  name: 'Divider',
  version: 1,
  label: 'Divider',
  icon: 'Minus',
  category: 'basic',
  palette: { id: 'divider', description: 'Horizontal line separator' },
  defaults: {
    style: 'solid',
    width: '100%',
    thickness: '1px',
    color: '#e5e7eb',
    margin: '16px',
    className: '',
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  schema: z.object({ style: scalar, width: scalar, thickness: scalar, color: scalar, margin: scalar, className: scalar }),
  controls: {
    style: {
      type: 'select', label: 'Style', fallback: 'solid',
      options: [
        { value: 'solid', label: 'Solid' }, { value: 'dashed', label: 'Dashed' },
        { value: 'dotted', label: 'Dotted' }, { value: 'double', label: 'Double' },
      ],
    },
    width: { type: 'unit', label: 'Width', fallback: '100%', units: ['%', 'px', 'rem'] },
    thickness: {
      type: 'select', label: 'Thickness', fallback: '1px',
      options: ['1px', '2px', '3px', '4px', '5px'].map((size) => ({ value: size, label: size })),
    },
    margin: { type: 'unit', label: 'Vertical Margin', fallback: '16px', units: ['px', 'rem', '%'] },
    className: { type: 'text', label: 'Custom Classes', placeholder: 'Enter Tailwind classes...' },
  },
  accepts: false,
  css: (props) => {
    const margin = length(props.margin ?? '16px');
    return {
      root: decls({
        'position': 'relative',
        'display': 'flex',
        'justify-content': 'center',
        'margin-top': margin,
        'margin-bottom': margin,
      }),
      parts: {
        ' > hr': decls({
          'width': length(props.width ?? '100%'),
          'border-width': '0',
          'border-top-width': length(props.thickness ?? '1px'),
          'border-style': value(props.style) ?? 'solid',
          'border-color': value(props.color) ?? '#e5e7eb',
        }),
      },
    };
  },
  View,
});
