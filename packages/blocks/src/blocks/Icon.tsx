import { z } from 'zod';
import { colorRef, iconPixels } from '@pagepress/types';
import { defineBlock, type ViewProps } from '../define.js';
import { decls, scalar, textProp, value } from '../values.js';

function View({ props, attrs, env, overlay, placeholder }: ViewProps) {
  const svg = env.icon(textProp(props.iconName, 'Star'), iconPixels(props.size, 24), Number(props.strokeWidth ?? 2) || 0);
  return <span {...attrs}>{overlay}{svg ?? placeholder}</span>;
}

export const Icon = defineBlock({
  name: 'Icon',
  version: 1,
  label: 'Icon',
  icon: 'Circle',
  category: 'basic',
  palette: { id: 'icon', description: 'Lucide icon display', props: { iconName: 'Star' } },
  defaults: {
    iconName: 'Star',
    size: '24px',
    strokeWidth: 2,
    className: '',
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  schema: z.object({ iconName: scalar, size: scalar, color: scalar, strokeWidth: scalar, className: scalar }),
  controls: {
    iconName: { type: 'icon', label: 'Select Icon', fallback: 'Star' },
    size: { type: 'unit', label: 'Size', fallback: '24px', units: ['px', 'rem'], min: 12, max: 128 },
    strokeWidth: { type: 'number', label: 'Stroke Width', fallback: 2, min: 0.5, max: 4, step: 0.5 },
    className: { type: 'text', label: 'Custom Classes', placeholder: 'Enter Tailwind classes...' },
  },
  accepts: false,
  css: (props) => ({
    root: decls({
      'position': 'relative',
      'display': 'inline-flex',
      'align-items': 'center',
      'justify-content': 'center',
      'color': value(props.color) ?? colorRef('foreground'),
    }),
  }),
  View,
});
