import { z } from 'zod';
import { defineBlock, type ViewProps } from '../define.js';
import { decls, length, scalar } from '../values.js';

function View({ attrs, overlay }: ViewProps) {
  return <div aria-hidden="true" {...attrs}>{overlay}</div>;
}

export const Spacer = defineBlock({
  name: 'Spacer',
  version: 1,
  label: 'Spacer',
  icon: 'MoveVertical',
  category: 'basic',
  palette: { id: 'spacer', description: 'Vertical spacing block', props: { height: '40px' } },
  defaults: { height: '40px', className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined },
  schema: z.object({ height: scalar, className: scalar }),
  controls: {
    height: { type: 'unit', label: 'Height', fallback: '40px', units: ['px', 'vh', 'rem'] },
    className: { type: 'text', label: 'Custom Classes', placeholder: 'Enter Tailwind classes...' },
  },
  accepts: false,
  css: (props) => ({
    root: decls({ 'position': 'relative', 'display': 'flex', 'height': length(props.height ?? '40px') }),
  }),
  View,
});
