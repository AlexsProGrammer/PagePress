import { z } from 'zod';
import { defineBlock, type ViewProps } from '../define.js';
import { safeUrl } from '../safety.js';
import { FONT_WEIGHTS, decls, length, pick, scalar, textProp, value } from '../values.js';

function View({ props, attrs, overlay }: ViewProps) {
  const href = safeUrl(textProp(props.href, '#')) || '#';
  const to = textProp(props.target, '_self') || '_self';
  return (
    <span className="pp-wrap">
      {overlay}
      <a {...attrs} href={href} target={to} rel={to === '_blank' ? 'noopener noreferrer' : undefined}>
        {textProp(props.text, 'Click here')}
      </a>
    </span>
  );
}

export const Link = defineBlock({
  name: 'Link',
  version: 1,
  label: 'Link',
  icon: 'Link2',
  category: 'basic',
  palette: { id: 'link', description: 'Styled anchor link', props: { text: 'Click here', href: '#' } },
  defaults: {
    text: 'Click here',
    href: '#',
    target: '_self',
    underline: 'hover',
    fontWeight: 'normal',
    className: '',
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  schema: z.object({
    text: scalar, href: scalar, target: scalar, underline: scalar, fontWeight: scalar, fontSize: scalar,
    color: scalar, hoverColor: scalar, className: scalar,
  }),
  controls: {
    text: { type: 'text', label: 'Link Text', dynamic: ['text'], placeholder: 'Click here' },
    href: { type: 'link', label: 'URL', dynamic: ['url'], placeholder: 'https://example.com' },
    target: {
      type: 'select', label: 'Open In', fallback: '_self',
      options: [{ value: '_self', label: 'Same Window' }, { value: '_blank', label: 'New Window' }],
    },
    underline: {
      type: 'select', label: 'Underline', fallback: 'hover',
      options: [{ value: 'always', label: 'Always' }, { value: 'hover', label: 'On Hover' }, { value: 'none', label: 'Never' }],
    },
    className: { type: 'text', label: 'Custom Classes', placeholder: 'Enter Tailwind classes...' },
  },
  accepts: false,
  css: (props) => {
    const underline = props.underline ?? 'hover';
    return {
      root: decls({
        'display': 'inline-block',
        'cursor': 'pointer',
        'color': value(props.color) ?? 'var(--pp-link-color)',
        'font-size': length(props.fontSize),
        'font-weight': pick(FONT_WEIGHTS, props.fontWeight, 'normal'),
        'text-decoration': underline === 'always' ? 'underline' : 'none',
      }),
      parts: {
        ':hover': decls({
          'color': value(props.hoverColor) ?? 'var(--pp-link-hover-color)',
          'text-decoration': underline === 'hover' ? 'underline' : undefined,
        }),
      },
    };
  },
  View,
});
