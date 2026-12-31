import { z } from 'zod';
import { defineBlock, type ViewProps } from '../define.js';
import { safeHtml } from '../safety.js';
import { FONT_WEIGHTS, decls, escapeHtml, length, pick, scalar, textProp, value } from '../values.js';

const LOREM = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit.';

function View({ props, attrs, env, overlay, content }: ViewProps) {
  if (content) return <div {...attrs}>{overlay}{content}</div>;
  const html = typeof props.htmlContent === 'string' && props.htmlContent
    ? props.htmlContent
    : `<p>${escapeHtml(textProp(props.text, LOREM))}</p>`;
  return (
    <div {...attrs}>
      {overlay}
      <div className="pp-rich" dangerouslySetInnerHTML={safeHtml(env, 'rich', html)} />
    </div>
  );
}

export const Text = defineBlock({
  name: 'Text',
  version: 1,
  label: 'Text',
  icon: 'Type',
  category: 'basic',
  palette: { id: 'text', description: 'Paragraph text block', props: { text: 'Edit this text' } },
  defaults: {
    text: LOREM,
    htmlContent: `<p>${LOREM}</p>`,
    fontWeight: 'normal',
    textAlign: 'left',
    letterSpacing: 0,
    className: '',
    useGlobalFont: true,
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  schema: z.object({
    text: scalar, htmlContent: scalar, fontSize: scalar, fontWeight: scalar, textAlign: scalar, color: scalar,
    lineHeight: scalar, letterSpacing: scalar, className: scalar,
  }),
  controls: {
    text: {
      type: 'richtext', label: 'Text Content', htmlProp: 'htmlContent', inline: true, syncsText: true,
      dynamic: ['text'], placeholder: 'Enter text...',
    },
    className: { type: 'text', label: 'Custom Classes', placeholder: 'Enter Tailwind classes...' },
  },
  accepts: false,
  css: (props) => ({
    root: decls({
      'position': 'relative',
      'font-size': length(props.fontSize || 'var(--pp-font-size-base)'),
      'font-weight': pick(FONT_WEIGHTS, props.fontWeight, 'normal'),
      'text-align': value(props.textAlign) ?? 'left',
      'color': value(props.color) ?? 'inherit',
      'line-height': value(props.lineHeight || (props.useGlobalFont === false ? 1.5 : 'var(--pp-line-height-body)')),
      'letter-spacing': length(props.letterSpacing ?? 0),
      'font-family': props.useGlobalFont === false ? undefined : 'var(--pp-font-body)',
    }),
  }),
  View,
});
