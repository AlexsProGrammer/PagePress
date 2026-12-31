// Columns and rows that change per screen, with named areas

import { z } from 'zod';
import { defineBlock } from '../define.js';
import { gridControls, gridRules, gridShape } from '../grid.js';
import { decls, length, paddings, scalar, sides } from '../values.js';
import { BoxView } from './containers.js';

export const Grid = defineBlock({
  name: 'Grid',
  version: 1,
  label: 'Grid',
  icon: 'LayoutGrid',
  category: 'layout',
  palette: { id: 'grid', description: 'Columns and rows for each screen size' },
  defaults: {
    gridColumns: '3', gridColumnsTablet: '2', gridColumnsMobile: '1', gap: 16,
    className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined,
  },
  schema: z.object({ ...gridShape, gap: scalar, ...paddings, className: scalar }),
  controls: {
    ...gridControls(() => true),
    gap: { type: 'number', label: 'Gap', suffix: 'px', fallback: 16, min: 0, max: 64, step: 4 },
    className: { type: 'text', label: 'Custom Classes', placeholder: 'Enter Tailwind classes...' },
  },
  accepts: true,
  css: (props) => {
    const grid = gridRules({ ...props, gap: props.gap ?? 16 }, { columns: 3, tablet: 2, mobile: 1 });
    return {
      root: decls({ 'display': 'grid', 'width': '100%', 'min-height': '40px', ...sides('padding', props, undefined), ...grid.root, 'gap': length(props.gap ?? 16) }),
      media: grid.media,
    };
  },
  View: BoxView,
});
