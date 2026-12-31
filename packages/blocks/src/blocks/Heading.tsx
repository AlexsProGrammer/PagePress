import { z } from 'zod';
import { colorRef, headingHtml, headingLevel } from '@pagepress/types';
import { defineBlock, type ViewProps } from '../define.js';
import { safeHtml, safeUrl } from '../safety.js';
import { FONT_WEIGHTS, decls, escapeHtml, length, pick, scalar, textProp, value } from '../values.js';

function View({ props, attrs, env, overlay, content }: ViewProps) {
  const Tag = `h${headingLevel(props.level)}` as 'h2';
  if (content) return <Tag {...attrs}>{overlay}{content}</Tag>;

  const source = typeof props.htmlContent === 'string' && props.htmlContent
    ? props.htmlContent
    : escapeHtml(textProp(props.text, 'Heading'));
  // A heading may not contain paragraphs
  const html = safeHtml(env, 'rich', source, { wrap: headingHtml });
  const href = safeUrl(props.linkUrl);

  if (href) {
    const to = textProp(props.linkTarget, '_self') || '_self';
    return (
      <Tag {...attrs}>
        {overlay}
        <a href={href} target={to} rel={to === '_blank' ? 'noopener noreferrer' : undefined} dangerouslySetInnerHTML={html} />
      </Tag>
    );
  }
  // With the editor's label inside, the text needs an element of its own
  return overlay
    ? <Tag {...attrs}>{overlay}<span dangerouslySetInnerHTML={html} /></Tag>
    : <Tag {...attrs} dangerouslySetInnerHTML={html} />;
}

export const Heading = defineBlock({
  name: 'Heading',
  version: 1,
  label: 'Heading',
  icon: 'Heading1',
  category: 'basic',
  palette: { id: 'heading', description: 'H1-H6 heading', props: { text: 'Heading' } },
  defaults: {
    text: 'Heading',
    htmlContent: 'Heading',
    level: 2,
    fontWeight: 'bold',
    textAlign: 'left',
    linkUrl: '',
    linkTarget: '_self',
    className: '',
    fontSizeModified: false,
    useGlobalFont: true,
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  schema: z.object({
    text: scalar, htmlContent: scalar, level: scalar, fontSize: scalar, fontWeight: scalar, textAlign: scalar,
    color: scalar, linkUrl: scalar, linkTarget: scalar, className: scalar,
  }),
  controls: {
    text: {
      type: 'richtext', label: 'Text', htmlProp: 'htmlContent', inline: true, syncsText: true, minimal: true,
      dynamic: ['text'], placeholder: 'Enter heading text...',
    },
    level: {
      type: 'select', label: 'Heading Level', fallback: 2,
      options: (_props, theme) => [1, 2, 3, 4, 5, 6].map((level) => ({
        value: level,
        label: `H${level} - ${theme.typography.headingSizes[`h${level}` as keyof typeof theme.typography.headingSizes].desktop}`,
      })),
      // The new level has its size from the theme, so a size of its own is removed
      onChange: (p) => {
        p.fontSizeModified = false;
        delete p.fontSize;
        const typography = (p.advancedStyling as { typography?: { fontSize?: unknown } } | undefined)?.typography;
        if (typography) delete typography.fontSize;
      },
      hint: (p, theme) => {
        const level = `h${headingLevel(p.level)}` as keyof typeof theme.typography.headingSizes;
        return p.fontSizeModified && p.fontSize !== undefined
          ? `Current size: ${String(p.fontSize)}px (customized)`
          : `Current size: ${theme.typography.headingSizes[level].desktop}`;
      },
    },
    linkUrl: { type: 'link', label: 'Link URL (optional)', dynamic: ['url'], placeholder: 'https://example.com' },
    linkTarget: {
      type: 'select', label: 'Open In', fallback: '_self', showIf: (p) => !!p.linkUrl,
      options: [{ value: '_self', label: 'Same Window' }, { value: '_blank', label: 'New Window' }],
    },
    className: { type: 'text', label: 'Custom Classes', placeholder: 'Enter Tailwind classes...' },
  },
  accepts: false,
  css: (props) => {
    const level = headingLevel(props.level);
    const size = props.fontSizeModified && props.fontSize ? props.fontSize : `var(--pp-font-size-h${level})`;
    const useTheme = props.useGlobalFont !== false;
    return {
      root: decls({
        'position': 'relative',
        'font-size': length(size),
        'font-weight': pick(FONT_WEIGHTS, props.fontWeight, 'bold'),
        'text-align': value(props.textAlign) ?? 'left',
        'color': value(props.color) ?? colorRef('foreground'),
        'font-family': useTheme ? 'var(--pp-font-heading)' : undefined,
        'line-height': useTheme ? 'var(--pp-line-height-heading)' : undefined,
      }),
      parts: {
        ' a': { 'color': 'inherit', 'text-decoration': 'none' },
        ' a:hover': { 'opacity': '0.8' },
      },
    };
  },
  View,
});
