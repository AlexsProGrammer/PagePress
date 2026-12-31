import { z } from 'zod';
import { colorRef, iconPixels } from '@pagepress/types';
import { defineBlock, type ViewProps } from '../define.js';
import { decls, length, paddings, scalar, sides, textProp, value } from '../values.js';

function View({ props, attrs, children, env, overlay, placeholder }: ViewProps) {
  const svg = env.icon(textProp(props.iconName, 'Star'), iconPixels(props.iconSize, 48), 1.5);
  const Tag = (/^h[2-6]$/.test(String(props.headingTag)) ? String(props.headingTag) : 'h3') as 'h3';
  return (
    <div {...attrs}>
      {overlay}
      <div className="pp-iconbox-icon">{svg ?? placeholder}</div>
      <div className="pp-iconbox-content">
        <Tag className="pp-iconbox-heading">{textProp(props.heading, 'Feature Title')}</Tag>
        <p className="pp-iconbox-text">{textProp(props.text, 'Add a short description about this feature.')}</p>
      </div>
      {children}
    </div>
  );
}

export const IconBox = defineBlock({
  name: 'IconBox',
  version: 1,
  label: 'Icon Box',
  icon: 'LayoutGrid',
  category: 'basic',
  palette: { id: 'iconbox', description: 'Icon with title and text', props: { iconName: 'Star', heading: 'Feature Title' } },
  defaults: {
    iconName: 'Star',
    iconSize: '48px',
    heading: 'Feature Title',
    headingTag: 'h3',
    text: 'Add a short description about this feature.',
    layout: 'top',
    gap: '16px',
    padding: '24px',
    backgroundColor: 'transparent',
    className: '',
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  schema: z.object({
    iconName: scalar, iconSize: scalar, iconColor: scalar, heading: scalar, headingTag: scalar, headingColor: scalar,
    text: scalar, textColor: scalar, layout: scalar, gap: scalar, ...paddings, backgroundColor: scalar, className: scalar,
  }),
  controls: {
    iconName: { type: 'icon', label: 'Select Icon', fallback: 'Star' },
    iconSize: { type: 'unit', label: 'Icon Size', fallback: '48px', units: ['px', 'rem'], min: 16, max: 128 },
    heading: { type: 'text', label: 'Heading', placeholder: 'Feature Title' },
    headingTag: {
      type: 'select', label: 'Heading Tag', fallback: 'h3',
      options: [2, 3, 4, 5, 6].map((level) => ({ value: `h${level}`, label: `H${level}` })),
    },
    text: { type: 'text', label: 'Description', placeholder: 'Add description...' },
    layout: {
      type: 'select', label: 'Layout', fallback: 'top',
      options: [{ value: 'top', label: 'Icon on Top' }, { value: 'left', label: 'Icon on Left' }, { value: 'right', label: 'Icon on Right' }],
    },
    gap: { type: 'unit', label: 'Gap', fallback: '16px', units: ['px', 'rem'] },
    className: { type: 'text', label: 'Custom Classes', placeholder: 'Enter Tailwind classes...' },
  },
  accepts: false,
  css: (props) => {
    const layout = props.layout ?? 'top';
    const stacked = layout === 'top';
    return {
      root: decls({
        'position': 'relative',
        'display': 'flex',
        'flex-direction': stacked ? 'column' : layout === 'right' ? 'row-reverse' : 'row',
        'align-items': stacked ? 'center' : 'flex-start',
        'text-align': stacked ? 'center' : 'left',
        'gap': length(props.gap ?? '16px'),
        ...sides('padding', props, '24px'),
        'background-color': value(props.backgroundColor) ?? 'transparent',
      }),
      parts: {
        ' > .pp-iconbox-icon': decls({ 'flex-shrink': '0', 'color': value(props.iconColor) ?? colorRef('primary') }),
        ' > .pp-iconbox-content': {
          'display': 'flex',
          'flex-direction': 'column',
          'align-items': stacked ? 'center' : 'flex-start',
        },
        ' .pp-iconbox-heading': decls({
          'margin': '0',
          'font-size': '1.25rem',
          'font-weight': '600',
          'color': value(props.headingColor) ?? colorRef('foreground'),
        }),
        ' .pp-iconbox-text': decls({
          'margin': '0',
          'margin-top': '0.5rem',
          'font-size': '0.875rem',
          'color': value(props.textColor) ?? colorRef('secondary'),
        }),
      },
    };
  },
  View,
});
