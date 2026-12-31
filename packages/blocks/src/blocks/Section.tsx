import { z } from 'zod';
import { BackgroundLayers, backgroundControls, backgroundRules, backgroundScript, backgroundShape } from '../background.js';
import { defineBlock, type ViewProps } from '../define.js';
import { JUSTIFY, decls, length, paddings, pick, scalar, sides, value } from '../values.js';

function View({ props, attrs, children, overlay }: ViewProps) {
  return (
    <section {...attrs}>
      {overlay}
      <BackgroundLayers props={props} />
      {/* Inner box for the content width */}
      <div className="pp-section-inner">{children}</div>
    </section>
  );
}

export const Section = defineBlock({
  name: 'Section',
  version: 1,
  label: 'Section',
  icon: 'LayoutDashboard',
  category: 'layout',
  palette: { id: 'section', description: 'Full-width page section' },
  defaults: {
    contentWidth: 'boxed',
    maxWidth: '',
    minHeight: '300px',
    verticalAlign: 'start',
    padding: '40px',
    backgroundColor: 'transparent',
    className: '',
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  schema: z.object({
    contentWidth: scalar, maxWidth: scalar, minHeight: scalar, verticalAlign: scalar, ...paddings,
    backgroundColor: scalar, className: scalar, ...backgroundShape,
  }),
  controls: {
    contentWidth: {
      type: 'select', label: 'Content Width', fallback: 'boxed',
      options: [{ value: 'full', label: 'Full Width' }, { value: 'boxed', label: 'Boxed' }],
    },
    maxWidth: {
      type: 'unit', label: 'Max Width', units: ['px', '%', 'vw', 'rem'], showIf: (p) => p.contentWidth === 'boxed',
      themeDefault: (theme) => theme.elements.container.maxWidth,
    },
    minHeight: { type: 'unit', label: 'Min Height', fallback: '100px', units: ['px', 'vh', '%', 'auto'] },
    verticalAlign: {
      type: 'select', label: 'Vertical Alignment', fallback: 'start',
      options: [{ value: 'start', label: 'Top' }, { value: 'center', label: 'Center' }, { value: 'end', label: 'Bottom' }],
    },
    className: { type: 'text', label: 'Custom Classes', placeholder: 'Enter Tailwind classes...' },
    ...backgroundControls,
  },
  accepts: true,
  css: (props) => {
    const boxed = (props.contentWidth ?? 'boxed') === 'boxed';
    const minHeight = length(props.minHeight ?? '100px');
    const layers = backgroundRules(props);
    return {
      root: decls({
        'position': 'relative',
        'width': '100%',
        'background-color': value(props.backgroundColor) ?? 'transparent',
        'min-height': minHeight,
        ...layers.root,
      }),
      parts: {
        ...layers.parts,
        ' > .pp-section-inner': decls({
          'display': 'flex',
          'flex-direction': 'column',
          'width': '100%',
          'height': '100%',
          'justify-content': pick(JUSTIFY, props.verticalAlign, 'start'),
          'max-width': boxed ? length(props.maxWidth || 'var(--pp-container-width)') : '100%',
          'margin-left': boxed ? 'auto' : undefined,
          'margin-right': boxed ? 'auto' : undefined,
          'min-height': minHeight,
          ...sides('padding', props, '40px'),
        }),
      },
    };
  },
  View,
  script: backgroundScript,
});
