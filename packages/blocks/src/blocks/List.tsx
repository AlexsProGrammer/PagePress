import { z } from 'zod';
import { colorRef } from '@pagepress/types';
import { defineBlock, type Props, type ViewProps } from '../define.js';
import { safeHtml } from '../safety.js';
import { decls, escapeHtml, length, paddings, pick, scalar, sides, value } from '../values.js';

/** The list as HTML: the rich text, or one built from the items */
function listHtml(props: Props): string {
  if (typeof props.htmlContent === 'string' && props.htmlContent) return props.htmlContent;
  const tag = props.listType === 'ol' ? 'ol' : 'ul';
  const items = Array.isArray(props.items) ? props.items : ['First item', 'Second item', 'Third item'];
  return `<${tag}>${items.map((item) => `<li>${escapeHtml(String(item))}</li>`).join('')}</${tag}>`;
}

function View({ props, attrs, env, overlay, content }: ViewProps) {
  return (
    <div {...attrs}>
      {overlay}
      {content ?? <div dangerouslySetInnerHTML={safeHtml(env, 'rich', listHtml(props))} />}
    </div>
  );
}

const LIST_STYLES: Record<string, string> = {
  disc: 'disc', circle: 'circle', square: 'square',
  decimal: 'decimal', alpha: 'lower-alpha', roman: 'lower-roman', none: 'none',
};

export const List = defineBlock({
  name: 'List',
  version: 1,
  label: 'List',
  icon: 'ListOrdered',
  category: 'basic',
  palette: { id: 'list', description: 'Bullet or numbered list' },
  defaults: {
    listType: 'ul',
    items: ['First item', 'Second item', 'Third item'],
    bulletStyle: 'disc',
    gap: '8px',
    padding: '0px',
    className: '',
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  schema: z.object({
    listType: scalar, items: z.array(z.unknown()).nullish(), htmlContent: scalar, bulletStyle: scalar, color: scalar,
    fontSize: scalar, lineHeight: scalar, gap: scalar, ...paddings, className: scalar,
  }),
  controls: {
    listType: {
      type: 'select', label: 'List Type', fallback: 'ul',
      options: [{ value: 'ul', label: 'Unordered (Bullets)' }, { value: 'ol', label: 'Ordered (Numbers)' }],
      onChange: (p, type) => { p.bulletStyle = type === 'ol' ? 'decimal' : 'disc'; },
    },
    bulletStyle: {
      type: 'select', label: 'Bullet Style', fallback: 'disc',
      options: (p) => (p.listType === 'ol'
        ? [{ value: 'decimal', label: '1, 2, 3' }, { value: 'alpha', label: 'a, b, c' }, { value: 'roman', label: 'i, ii, iii' }]
        : [{ value: 'disc', label: '● Disc' }, { value: 'circle', label: '○ Circle' }, { value: 'square', label: '■ Square' }]
      ).concat({ value: 'none', label: 'None' }),
    },
    htmlContent: {
      type: 'richtext', label: 'List Items', htmlProp: 'htmlContent', inline: true, initialHtml: listHtml,
      placeholder: 'Enter list items...',
    },
    gap: { type: 'unit', label: 'Item Gap', fallback: '8px', units: ['px', 'rem'] },
    className: { type: 'text', label: 'Custom Classes', placeholder: 'Enter Tailwind classes...' },
  },
  accepts: false,
  css: (props) => {
    const marked = props.bulletStyle !== 'none';
    const ownSize = props.fontSize && props.fontSize !== '16px';
    const lists = {
      'list-style-type': pick(LIST_STYLES, props.bulletStyle, 'disc'),
      'list-style-position': 'outside',
      'padding-left': marked ? '1.5em' : '0',
      'margin-left': marked ? '1em' : '0',
    };
    return {
      root: decls({
        'position': 'relative',
        'color': value(props.color) ?? colorRef('foreground'),
        'font-size': length(ownSize ? props.fontSize : 'var(--pp-font-size-base)'),
        'line-height': value(props.lineHeight || 'var(--pp-line-height-body)'),
        ...sides('padding', props, '0px'),
      }),
      parts: {
        ' ul': lists,
        ' ol': lists,
        ' li': decls({ 'margin-bottom': length(props.gap ?? '8px') }),
        ' li:last-child': { 'margin-bottom': '0' },
      },
    };
  },
  View,
});
