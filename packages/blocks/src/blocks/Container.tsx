import { z } from 'zod';
import { backgroundControls, backgroundRules, backgroundScript, backgroundShape } from '../background.js';
import { gridControls, gridRules, gridShape } from '../grid.js';
import { defineBlock } from '../define.js';
import { ALIGN, JUSTIFY, decls, length, paddings, margins, pick, scalar, sides, value } from '../values.js';
import { BoxView } from './containers.js';

export const Container = defineBlock({
  name: 'Container',
  version: 1,
  label: 'Container',
  icon: 'Box',
  category: 'layout',
  palette: { id: 'container', description: 'Flex/Grid layout wrapper' },
  defaults: {
    htmlTag: 'div',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'start',
    alignItems: 'stretch',
    gap: 8,
    margin: 0,
    backgroundColor: 'transparent',
    borderRadius: 0,
    borderWidth: 0,
    borderColor: '#e5e7eb',
    minHeight: 60,
    width: 'full',
    className: '',
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  schema: z.object({
    htmlTag: scalar, display: scalar, flexDirection: scalar, justifyContent: scalar, alignItems: scalar,
    gap: scalar, ...paddings, ...margins, backgroundColor: scalar, borderRadius: scalar, borderWidth: scalar,
    borderColor: scalar, minHeight: scalar, width: scalar, className: scalar, ...gridShape, ...backgroundShape,
  }),
  controls: {
    htmlTag: { type: 'tag', label: 'HTML Tag', fallback: 'div' },
    display: {
      type: 'select', label: 'Display', fallback: 'flex',
      options: [{ value: 'block', label: 'Block' }, { value: 'flex', label: 'Flex' }, { value: 'grid', label: 'Grid' }],
    },
    flexDirection: {
      type: 'select', label: 'Direction', fallback: 'column', showIf: (p) => p.display === 'flex',
      options: [
        { value: 'row', label: 'Row' }, { value: 'column', label: 'Column' },
        { value: 'row-reverse', label: 'Row Reverse' }, { value: 'column-reverse', label: 'Column Reverse' },
      ],
    },
    justifyContent: {
      type: 'select', label: 'Justify Content', fallback: 'start', showIf: (p) => p.display === 'flex',
      options: [
        { value: 'start', label: 'Start' }, { value: 'center', label: 'Center' }, { value: 'end', label: 'End' },
        { value: 'between', label: 'Space Between' }, { value: 'around', label: 'Space Around' }, { value: 'evenly', label: 'Space Evenly' },
      ],
    },
    alignItems: {
      type: 'select', label: 'Align Items', fallback: 'stretch', showIf: (p) => p.display === 'flex',
      options: [
        { value: 'start', label: 'Start' }, { value: 'center', label: 'Center' }, { value: 'end', label: 'End' },
        { value: 'stretch', label: 'Stretch' }, { value: 'baseline', label: 'Baseline' },
      ],
    },
    gap: { type: 'number', label: 'Gap', suffix: 'px', fallback: 0, min: 0, max: 64, step: 4 },
    width: {
      type: 'select', label: 'Width', fallback: 'full',
      options: [{ value: 'auto', label: 'Auto' }, { value: 'full', label: 'Full' }, { value: 'fit', label: 'Fit Content' }],
    },
    minHeight: { type: 'number', label: 'Min Height', suffix: 'px', fallback: 0, min: 0, max: 500, step: 10 },
    className: { type: 'text', label: 'Custom Classes (Tailwind)', placeholder: 'Enter Tailwind classes...' },
    ...gridControls((p) => p.display === 'grid'),
    ...backgroundControls,
  },
  accepts: true,
  css: (props, isRoot) => {
    const display = value(props.display) ?? 'flex';
    const flex = display === 'flex';
    const width = props.width ?? 'full';
    const borderWidth = Number(props.borderWidth ?? 0);
    const minHeight = props.minHeight ?? 60;
    const grid = display === 'grid' ? gridRules(props) : undefined;
    const layers = backgroundRules(props);
    return {
      ...(grid && { media: grid.media }),
      parts: layers.parts,
      root: decls({
        'position': 'relative',
        'display': display,
        'flex-direction': flex ? (value(props.flexDirection) ?? 'column') : undefined,
        'justify-content': flex ? pick(JUSTIFY, props.justifyContent, 'start') : undefined,
        'align-items': flex ? pick(ALIGN, props.alignItems, 'stretch') : undefined,
        'width': width === 'full' ? '100%' : width === 'fit' ? 'fit-content' : 'auto',
        'gap': length(props.gap ?? 8),
        // The theme's padding may have several values, so it is not split into sides
        'padding': props.padding === undefined ? 'var(--pp-container-padding)' : undefined,
        ...sides('padding', props, undefined),
        ...sides('margin', props, 0),
        'background-color': value(props.backgroundColor) ?? 'transparent',
        'border-radius': length(props.borderRadius ?? 0),
        'border': borderWidth > 0 ? `${borderWidth}px solid ${value(props.borderColor) ?? '#e5e7eb'}` : undefined,
        // The empty page is 400px high so that blocks can be dropped on it. That is not part of the page
        'min-height': isRoot && Number(minHeight) === 400 ? undefined : length(minHeight),
        ...grid?.root,
        ...layers.root,
      }),
    };
  },
  View: BoxView,
  script: backgroundScript,
});
