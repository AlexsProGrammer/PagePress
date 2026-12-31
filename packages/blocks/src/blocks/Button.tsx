import { z } from 'zod';
import { colorRef, iconPixels, type CssDecls } from '@pagepress/types';
import { defineBlock, type ViewProps } from '../define.js';
import { safeUrl } from '../safety.js';
import { decls, flag, length, scalar, textProp, value } from '../values.js';

function View({ props, attrs, env, overlay }: ViewProps) {
  const size = iconPixels(props.iconSize, 16);
  const content = (
    <>
      {env.icon(props.iconBefore, size, 2)}
      {textProp(props.text, 'Click me')}
      {env.icon(props.iconAfter, size, 2)}
    </>
  );
  const to = textProp(props.target, '_self') || '_self';
  return (
    <span className={props.fullWidth ? 'pp-wrap pp-wrap-full' : 'pp-wrap'}>
      {overlay}
      {props.href
        ? <a {...attrs} href={safeUrl(props.href) || '#'} target={to} rel={to === '_blank' ? 'noopener noreferrer' : undefined}>{content}</a>
        : <button {...attrs} type="button">{content}</button>}
    </span>
  );
}

/** The medium size takes its padding from the theme */
const BUTTON_SIZES: Record<string, CssDecls> = {
  sm: { 'height': '32px', 'padding-left': '12px', 'padding-right': '12px', 'line-height': '1.4286' },
  md: { 'min-height': '40px', 'padding': 'var(--pp-button-padding)', 'line-height': '1.4286' },
  lg: { 'height': '48px', 'padding-left': '24px', 'padding-right': '24px', 'line-height': '1.5' },
};

/** A button in a theme colour, a little lighter under the pointer */
function filled(color: string): { root: CssDecls; hover: CssDecls } {
  return {
    root: { 'background-color': colorRef(color), 'color': '#ffffff' },
    hover: { 'background-color': `color-mix(in srgb, ${colorRef(color)} 90%, black)`, 'color': '#ffffff' },
  };
}

const BUTTON_VARIANTS: Record<string, { root: CssDecls; hover: CssDecls }> = {
  primary: filled('primary'),
  secondary: filled('secondary'),
  outline: {
    root: { 'background-color': 'hsl(0 0% 100%)', 'color': 'inherit', 'border': '1px solid hsl(0 0% 89.8%)' },
    hover: { 'background-color': 'hsl(0 0% 96.1%)', 'color': 'hsl(0 0% 9%)' },
  },
  ghost: {
    root: { 'background-color': 'transparent', 'color': 'inherit' },
    hover: { 'background-color': 'hsl(0 0% 96.1%)', 'color': 'hsl(0 0% 9%)' },
  },
  destructive: {
    root: { 'background-color': 'hsl(0 84.2% 60.2%)', 'color': 'hsl(0 0% 98%)' },
    hover: { 'background-color': 'hsl(0 84.2% 60.2% / 0.9)' },
  },
};

export const Button = defineBlock({
  name: 'Button',
  version: 1,
  label: 'Button',
  icon: 'MousePointer2',
  category: 'basic',
  palette: { id: 'button', description: 'Interactive button', props: { text: 'Click me' } },
  defaults: {
    text: 'Click me',
    variant: 'primary',
    size: 'md',
    href: '',
    target: '_self',
    fullWidth: false,
    className: '',
    iconBefore: '',
    iconAfter: '',
    iconSize: 16,
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  schema: z.object({
    text: scalar, variant: scalar, size: scalar, href: scalar, target: scalar, fullWidth: flag, className: scalar,
    iconBefore: scalar, iconAfter: scalar, iconSize: scalar, borderRadius: scalar, backgroundColor: scalar, textColor: scalar,
  }),
  controls: {
    text: { type: 'text', label: 'Button Text', dynamic: ['text'], placeholder: 'Enter button text...' },
    variant: {
      type: 'select', label: 'Variant', fallback: 'primary',
      options: [
        { value: 'primary', label: 'Primary' }, { value: 'secondary', label: 'Secondary' }, { value: 'outline', label: 'Outline' },
        { value: 'ghost', label: 'Ghost' }, { value: 'destructive', label: 'Destructive' },
      ],
    },
    size: {
      type: 'select', label: 'Size', fallback: 'md',
      options: [{ value: 'sm', label: 'Small' }, { value: 'md', label: 'Medium' }, { value: 'lg', label: 'Large' }],
    },
    fullWidth: { type: 'switch', label: 'Full Width', fallback: false },
    iconBefore: { type: 'icon', label: 'Icon Before Text' },
    iconAfter: { type: 'icon', label: 'Icon After Text' },
    iconSize: {
      type: 'number', label: 'Icon Size', suffix: 'px', fallback: 16, min: 12, max: 32, step: 2,
      showIf: (p) => !!(p.iconBefore || p.iconAfter),
    },
    href: { type: 'link', label: 'URL (optional)', dynamic: ['url'], placeholder: 'https://example.com' },
    target: {
      type: 'select', label: 'Target', fallback: '_self', showIf: (p) => !!p.href,
      options: [{ value: '_self', label: 'Same Window' }, { value: '_blank', label: 'New Window' }],
    },
    className: { type: 'text', label: 'Custom Classes', placeholder: 'Enter Tailwind classes...' },
  },
  accepts: false,
  css: (props) => {
    const size = BUTTON_SIZES[String(props.size)] ?? BUTTON_SIZES.md!;
    const custom = Boolean(props.backgroundColor || props.textColor);
    const variant = custom ? undefined : (BUTTON_VARIANTS[String(props.variant)] ?? BUTTON_VARIANTS.primary!);
    return {
      root: decls({
        'display': 'inline-flex',
        'align-items': 'center',
        'justify-content': 'center',
        ...size,
        'font-size': 'var(--pp-button-font-size)',
        'font-weight': '500',
        'text-decoration': 'none',
        'cursor': 'pointer',
        'border-radius': length(props.borderRadius ?? 'var(--pp-button-radius)'),
        'width': props.fullWidth ? '100%' : undefined,
        'gap': props.iconBefore || props.iconAfter ? '8px' : undefined,
        // With colours of its own, a button does not take the link colour
        ...(variant?.root ?? { 'color': 'inherit' }),
        ...decls({ 'background-color': value(props.backgroundColor), 'color': value(props.textColor) }),
      }),
      parts: {
        ':focus-visible': { 'outline': '2px solid hsl(0 0% 3.9%)', 'outline-offset': '2px' },
        ...(variant && { ':hover': variant.hover }),
      },
    };
  },
  View,
});
