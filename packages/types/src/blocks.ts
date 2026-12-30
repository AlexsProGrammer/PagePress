// PagePress v0.0.30 - 2026-12-30
// How the blocks look. The builder and the public renderer both take their CSS from here,
// so a rule changed for one is changed for the other. The markup is still written twice
// (builder components and renderer.ts)

import {
  BREAKPOINT_MAX_WIDTHS,
  cssRule,
  ensureUnit,
  pseudoRules,
  stylingToCSS,
  type AdvancedStyling,
  type BreakpointStyling,
  type CssDecls,
  type PseudoStateStyling,
} from './styles.js';
import { HEADING_FONT_SIZES } from './typography.js';

type Props = Record<string, unknown>;

/** The parts of the theme that change how blocks look */
export interface BlockTheme {
  headingFont: string;
  bodyFont: string;
  headingLineHeight: number;
  bodyLineHeight: number;
  baseFontSize: number;
}

/** The public site has no theme yet, so it uses these (Plan 12) */
export const DEFAULT_BLOCK_THEME: BlockTheme = {
  headingFont: 'system-ui',
  bodyFont: 'system-ui',
  headingLineHeight: 1.2,
  bodyLineHeight: 1.6,
  baseFontSize: 16,
};

// ─── Values ────────────────────────────────────────────────────────────

/** A stored value as CSS. It cannot end its declaration or its rule */
function value(input: unknown): string | undefined {
  if (typeof input !== 'string' && typeof input !== 'number') return undefined;
  const text = String(input).replace(/[{}<>;]/g, '').trim();
  return text || undefined;
}

function length(input: unknown): string | undefined {
  return value(ensureUnit(input));
}

/** Declarations without the ones that have no value */
function decls(entries: Record<string, string | undefined>): CssDecls {
  return Object.fromEntries(Object.entries(entries).filter((e): e is [string, string] => e[1] !== undefined));
}

/** `padding-top` and so on. A side of its own wins over the value for all sides */
function sides(property: 'padding' | 'margin', props: Props, fallback: unknown): Record<string, string | undefined> {
  const all = props[property] ?? fallback;
  return Object.fromEntries(
    ['Top', 'Right', 'Bottom', 'Left'].map((side) => [
      `${property}-${side.toLowerCase()}`,
      length(props[`${property}${side}`] ?? all),
    ]),
  );
}

const JUSTIFY: Record<string, string> = {
  start: 'flex-start', center: 'center', end: 'flex-end',
  between: 'space-between', around: 'space-around', evenly: 'space-evenly',
};
const ALIGN: Record<string, string> = {
  auto: 'auto', start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch', baseline: 'baseline',
};
const FONT_WEIGHTS: Record<string, string> = { normal: '400', medium: '500', semibold: '600', bold: '700' };

function pick(map: Record<string, string>, key: unknown, fallback: string): string {
  return Object.hasOwn(map, String(key)) ? map[String(key)]! : (map[fallback] ?? fallback);
}

/** `level` is stored as 2 or as "h2" */
export function headingLevel(level: unknown): 1 | 2 | 3 | 4 | 5 | 6 {
  const number = Math.round(Number(String(level ?? '').replace(/^h/i, '')));
  return (number >= 1 && number <= 6 ? number : 2) as 1 | 2 | 3 | 4 | 5 | 6;
}

/** An icon size such as 24, "24" or "24px" as a number */
export function iconPixels(size: unknown, fallback: number): number {
  const number = parseInt(String(size ?? ''), 10);
  return Number.isFinite(number) && number >= 0 ? number : fallback;
}

/** Uploads stored with the address of the development server */
export function localUploadUrl(url: string): string {
  return url.replace(/^https?:\/\/localhost:3000(?=\/uploads\/)/, '');
}

// ─── Block rules ───────────────────────────────────────────────────────

interface BlockRules {
  /** Declarations of the element itself */
  root: CssDecls;
  /** Rules for its parts. The key is appended to the element's selector */
  parts?: Record<string, CssDecls>;
}

type BlockRule = (props: Props, theme: BlockTheme, isRoot: boolean) => BlockRules;

function container(props: Props, _theme: BlockTheme, isRoot: boolean): BlockRules {
  const display = value(props.display) ?? 'flex';
  const flex = display === 'flex';
  const width = props.width ?? 'full';
  const borderWidth = Number(props.borderWidth ?? 0);
  const minHeight = props.minHeight ?? 60;
  return {
    root: decls({
      'position': 'relative',
      'display': display,
      'flex-direction': flex ? (value(props.flexDirection) ?? 'column') : undefined,
      'justify-content': flex ? pick(JUSTIFY, props.justifyContent, 'start') : undefined,
      'align-items': flex ? pick(ALIGN, props.alignItems, 'stretch') : undefined,
      'width': width === 'full' ? '100%' : width === 'fit' ? 'fit-content' : 'auto',
      'gap': length(props.gap ?? 8),
      ...sides('padding', props, 16),
      ...sides('margin', props, 0),
      'background-color': value(props.backgroundColor) ?? 'transparent',
      'border-radius': length(props.borderRadius ?? 0),
      'border': borderWidth > 0 ? `${borderWidth}px solid ${value(props.borderColor) ?? '#e5e7eb'}` : undefined,
      // The empty page is 400px high so that blocks can be dropped on it. That is not part of the page
      'min-height': isRoot && Number(minHeight) === 400 ? undefined : length(minHeight),
    }),
  };
}

const div: BlockRule = (props) => ({
  root: decls({
    'position': 'relative',
    'min-height': '30px',
    ...sides('margin', props, '0px'),
    ...sides('padding', props, '16px'),
    'background-color': value(props.backgroundColor) ?? 'transparent',
  }),
});

const section: BlockRule = (props) => {
  const boxed = (props.contentWidth ?? 'boxed') === 'boxed';
  const minHeight = length(props.minHeight ?? '100px');
  return {
    root: decls({
      'position': 'relative',
      'width': '100%',
      'background-color': value(props.backgroundColor) ?? 'transparent',
      'min-height': minHeight,
    }),
    parts: {
      ' > .pp-section-inner': decls({
        'display': 'flex',
        'flex-direction': 'column',
        'width': '100%',
        'height': '100%',
        'justify-content': pick(JUSTIFY, props.verticalAlign, 'start'),
        'max-width': boxed ? length(props.maxWidth ?? '1200px') : '100%',
        'margin-left': boxed ? 'auto' : undefined,
        'margin-right': boxed ? 'auto' : undefined,
        'min-height': minHeight,
        ...sides('padding', props, '40px'),
      }),
    },
  };
};

const row: BlockRule = (props) => ({
  root: decls({
    'position': 'relative',
    'display': 'flex',
    'flex-direction': 'row',
    'width': '100%',
    'min-height': '50px',
    'justify-content': pick(JUSTIFY, props.justifyContent, 'start'),
    'align-items': pick(ALIGN, props.alignItems, 'stretch'),
    'flex-wrap': props.wrap === false ? 'nowrap' : 'wrap',
    'gap': length(props.gap ?? '16px'),
    ...sides('margin', props, '0px'),
    ...sides('padding', props, '0px'),
    'background-color': value(props.backgroundColor) ?? 'transparent',
  }),
});

const column: BlockRule = (props) => {
  const width = value(props.width) ?? 'auto';
  const fraction = width.endsWith('fr') ? String(parseFloat(width) || 1) : undefined;
  const fixed = width !== 'auto' && !fraction ? length(width) : undefined;
  const maxWidth = value(props.maxWidth) ?? 'none';
  return {
    root: decls({
      'position': 'relative',
      'flex-grow': fixed ? '0' : (fraction ?? '1'),
      'flex-shrink': fixed ? '0' : (fraction ?? '1'),
      'flex-basis': fixed ?? '0%',
      'width': fixed,
      'min-height': '50px',
      'min-width': length(props.minWidth ?? '0px'),
      'max-width': maxWidth === 'none' ? undefined : length(maxWidth),
      'order': value(props.order ?? 0),
      'align-self': pick(ALIGN, props.alignSelf, 'auto'),
      'background-color': value(props.backgroundColor) ?? 'transparent',
      ...sides('padding', props, '16px'),
    }),
  };
};

const text: BlockRule = (props, theme) => ({
  root: decls({
    'position': 'relative',
    'font-size': length(props.fontSize || theme.baseFontSize),
    'font-weight': pick(FONT_WEIGHTS, props.fontWeight, 'normal'),
    'text-align': value(props.textAlign) ?? 'left',
    'color': value(props.color) ?? 'inherit',
    'line-height': value(props.lineHeight || (props.useGlobalFont === false ? 1.5 : theme.bodyLineHeight)),
    'letter-spacing': length(props.letterSpacing ?? 0),
    'font-family': props.useGlobalFont === false ? undefined : value(theme.bodyFont),
  }),
});

const heading: BlockRule = (props, theme) => {
  const level = headingLevel(props.level);
  const size = props.fontSizeModified && props.fontSize !== undefined ? props.fontSize : HEADING_FONT_SIZES[level];
  const useTheme = props.useGlobalFont !== false;
  return {
    root: decls({
      'position': 'relative',
      'font-size': length(size),
      'font-weight': pick(FONT_WEIGHTS, props.fontWeight, 'bold'),
      'text-align': value(props.textAlign) ?? 'left',
      'color': value(props.color) ?? '#000000',
      'font-family': useTheme ? value(theme.headingFont) : undefined,
      'line-height': useTheme ? value(theme.headingLineHeight) : undefined,
    }),
    parts: {
      ' a': { 'color': 'inherit', 'text-decoration': 'none' },
      ' a:hover': { 'opacity': '0.8' },
    },
  };
};

const image: BlockRule = (props) => {
  const { width = 'full', height = 'auto' } = props as { width?: unknown; height?: unknown };
  const box = {
    'width': typeof width === 'number' ? `${width}px` : width === 'full' ? '100%' : 'auto',
    'height': typeof height === 'number' ? `${height}px` : 'auto',
    'border-radius': length(props.borderRadius ?? 0),
  };
  if (props.src) return { root: decls({ ...box, 'object-fit': value(props.objectFit) ?? 'cover' }) };

  // No image chosen: a box with the alternative text
  return {
    root: decls({
      ...box,
      'height': box.height === 'auto' ? '100px' : box.height,
      'display': 'flex',
      'align-items': 'center',
      'justify-content': 'center',
      'padding': '16px',
      'background-color': 'hsl(0 0% 96.1% / 0.5)',
      'color': 'hsl(0 0% 45.1%)',
      'font-size': '14px',
      'line-height': '1.4286',
    }),
  };
};

const BUTTON_SIZES: Record<string, { height: string; padding: string; lineHeight: string }> = {
  sm: { height: '32px', padding: '12px', lineHeight: '1.4286' },
  md: { height: '40px', padding: '16px', lineHeight: '1.4286' },
  lg: { height: '48px', padding: '24px', lineHeight: '1.5' },
};

const BUTTON_VARIANTS: Record<string, { root: CssDecls; hover: CssDecls }> = {
  primary: {
    root: { 'background-color': 'hsl(0 0% 9%)', 'color': 'hsl(0 0% 98%)' },
    hover: { 'background-color': 'hsl(0 0% 9% / 0.9)' },
  },
  secondary: {
    root: { 'background-color': 'hsl(0 0% 96.1%)', 'color': 'hsl(0 0% 9%)' },
    hover: { 'background-color': 'hsl(0 0% 96.1% / 0.8)' },
  },
  outline: {
    root: { 'background-color': 'hsl(0 0% 100%)', 'border': '1px solid hsl(0 0% 89.8%)' },
    hover: { 'background-color': 'hsl(0 0% 96.1%)', 'color': 'hsl(0 0% 9%)' },
  },
  ghost: {
    root: { 'background-color': 'transparent' },
    hover: { 'background-color': 'hsl(0 0% 96.1%)', 'color': 'hsl(0 0% 9%)' },
  },
  destructive: {
    root: { 'background-color': 'hsl(0 84.2% 60.2%)', 'color': 'hsl(0 0% 98%)' },
    hover: { 'background-color': 'hsl(0 84.2% 60.2% / 0.9)' },
  },
};

const button: BlockRule = (props, theme) => {
  const size = BUTTON_SIZES[String(props.size)] ?? BUTTON_SIZES.md!;
  const custom = Boolean(props.backgroundColor || props.textColor);
  const variant = custom ? undefined : (BUTTON_VARIANTS[String(props.variant)] ?? BUTTON_VARIANTS.primary!);
  return {
    root: decls({
      'display': 'inline-flex',
      'align-items': 'center',
      'justify-content': 'center',
      'height': size.height,
      'padding-left': size.padding,
      'padding-right': size.padding,
      'font-size': length(theme.baseFontSize),
      'font-weight': '500',
      'line-height': size.lineHeight,
      'text-decoration': 'none',
      'cursor': 'pointer',
      'border-radius': length(props.borderRadius ?? 6),
      'width': props.fullWidth ? '100%' : undefined,
      'gap': props.iconBefore || props.iconAfter ? '8px' : undefined,
      ...variant?.root,
      ...decls({ 'background-color': value(props.backgroundColor), 'color': value(props.textColor) }),
    }),
    parts: {
      ':focus-visible': { 'outline': '2px solid hsl(0 0% 3.9%)', 'outline-offset': '2px' },
      ...(variant && { ':hover': variant.hover }),
    },
  };
};

const link: BlockRule = (props) => {
  const underline = props.underline ?? 'hover';
  return {
    root: decls({
      'display': 'inline-block',
      'cursor': 'pointer',
      'color': value(props.color) ?? '#3b82f6',
      'font-size': length(props.fontSize ?? '16px'),
      'font-weight': pick(FONT_WEIGHTS, props.fontWeight, 'normal'),
      'text-decoration': underline === 'always' ? 'underline' : 'none',
    }),
    parts: {
      ':hover': decls({
        'color': value(props.hoverColor) ?? '#2563eb',
        'text-decoration': underline === 'hover' ? 'underline' : undefined,
      }),
    },
  };
};

const divider: BlockRule = (props) => {
  const margin = length(props.margin ?? '16px');
  return {
    root: decls({
      'position': 'relative',
      'display': 'flex',
      'justify-content': 'center',
      'margin-top': margin,
      'margin-bottom': margin,
    }),
    parts: {
      ' > hr': decls({
        'width': length(props.width ?? '100%'),
        'border-width': '0',
        'border-top-width': length(props.thickness ?? '1px'),
        'border-style': value(props.style) ?? 'solid',
        'border-color': value(props.color) ?? '#e5e7eb',
      }),
    },
  };
};

const spacer: BlockRule = (props) => ({
  root: decls({ 'position': 'relative', 'display': 'flex', 'height': length(props.height ?? '40px') }),
});

const icon: BlockRule = (props) => ({
  root: decls({
    'position': 'relative',
    'display': 'inline-flex',
    'align-items': 'center',
    'justify-content': 'center',
    'color': value(props.color) ?? '#000000',
  }),
});

const iconBox: BlockRule = (props) => {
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
      ' > .pp-iconbox-icon': decls({ 'flex-shrink': '0', 'color': value(props.iconColor) ?? '#3b82f6' }),
      ' > .pp-iconbox-content': {
        'display': 'flex',
        'flex-direction': 'column',
        'align-items': stacked ? 'center' : 'flex-start',
      },
      ' .pp-iconbox-heading': decls({
        'margin': '0',
        'font-size': '1.25rem',
        'font-weight': '600',
        'color': value(props.headingColor) ?? '#000000',
      }),
      ' .pp-iconbox-text': decls({
        'margin': '0',
        'margin-top': '0.5rem',
        'font-size': '0.875rem',
        'color': value(props.textColor) ?? '#6b7280',
      }),
    },
  };
};

const ASPECT_RATIOS: Record<string, string> = { '16:9': '56.25%', '4:3': '75%', '1:1': '100%', '21:9': '42.86%' };

const video: BlockRule = (props) => ({
  root: decls({ 'position': 'relative', 'width': length(props.width ?? '100%') ?? '100%' }),
  parts: {
    ' > .pp-video-frame': {
      'position': 'relative',
      'width': '100%',
      'overflow': 'hidden',
      'background-color': 'hsl(0 0% 96.1%)',
      'padding-bottom': pick(ASPECT_RATIOS, props.aspectRatio, '16:9'),
    },
    ' > .pp-video-frame > *': {
      'position': 'absolute',
      'inset': '0',
      'width': '100%',
      'height': '100%',
      'border': '0',
    },
    ' > .pp-video-frame > video': { 'object-fit': 'cover' },
    ' > .pp-video-frame > .pp-video-error': {
      'display': 'flex',
      'align-items': 'center',
      'justify-content': 'center',
      'font-size': '14px',
      'color': 'hsl(0 0% 45.1%)',
    },
  },
});

const htmlBlock: BlockRule = (props) => ({
  root: decls({ 'position': 'relative', 'min-height': length(props.minHeight ?? 60) }),
});

const LIST_STYLES: Record<string, string> = {
  disc: 'disc', circle: 'circle', square: 'square',
  decimal: 'decimal', alpha: 'lower-alpha', roman: 'lower-roman', none: 'none',
};

const list: BlockRule = (props, theme) => {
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
      'color': value(props.color) ?? '#000000',
      'font-size': length(ownSize ? props.fontSize : theme.baseFontSize),
      'line-height': value(props.lineHeight ?? '1.6'),
      ...sides('padding', props, '0px'),
    }),
    parts: {
      ' ul': lists,
      ' ol': lists,
      ' li': decls({ 'margin-bottom': length(props.gap ?? '8px') }),
      ' li:last-child': { 'margin-bottom': '0' },
    },
  };
};

/** Every block, by the name it has in stored content */
export const BLOCK_RULES: Record<string, BlockRule> = {
  Container: container,
  Div: div,
  Section: section,
  Row: row,
  Column: column,
  Text: text,
  Heading: heading,
  Image: image,
  Button: button,
  Link: link,
  Divider: divider,
  Spacer: spacer,
  Icon: icon,
  IconBox: iconBox,
  Video: video,
  HTMLBlock: htmlBlock,
  List: list,
};

// ─── Element CSS ───────────────────────────────────────────────────────

export interface ElementCssOptions {
  theme?: BlockTheme;
  /** The element is the root of a public page or of the preview */
  isRoot?: boolean;
  /** Also write the `.bp-tablet` and `.bp-mobile` rules, which the builder uses to imitate a narrow screen */
  simulate?: boolean;
}

/** Without the declarations that the element's own styling sets */
function without(css: CssDecls, set: CssDecls, matches: (property: string) => boolean): CssDecls {
  return Object.fromEntries(Object.entries(css).filter(([property]) => !(matches(property) && property in set)));
}

/**
 * All CSS of one element: the look of its block, then its advanced styling, which wins
 * property by property, then states, breakpoints and custom CSS
 */
export function elementCss(selector: string, type: string, props: Props, options: ElementCssOptions = {}): string {
  const rule = Object.hasOwn(BLOCK_RULES, type) ? BLOCK_RULES[type] : undefined;
  const block = rule?.(props, options.theme ?? DEFAULT_BLOCK_THEME, options.isRoot ?? false) ?? { root: {} };
  const own = stylingToCSS(props.advancedStyling as Partial<AdvancedStyling> | undefined);
  const parts = Object.entries(block.parts ?? {});

  const rules = [cssRule(selector, block.root)];
  for (const [suffix, css] of parts) {
    // A section keeps its padding and height on an inner box, and a hover colour beats the
    // element's own colour. In both cases the styling of the element has to win
    const overridable = suffix === ' > .pp-section-inner'
      ? (property: string) => property.startsWith('padding-') || property === 'min-height'
      : suffix.startsWith(':') ? () => true : () => false;
    rules.push(cssRule(`${selector}${suffix}`, without(css, own, overridable)));
  }
  rules.push(cssRule(selector, own));
  rules.push(...pseudoRules(selector, props.pseudoStateStyling as PseudoStateStyling | undefined));

  const breakpoints = (props.breakpointStyling ?? {}) as BreakpointStyling;
  for (const [name, maxWidth] of Object.entries(BREAKPOINT_MAX_WIDTHS)) {
    const entry = breakpoints[name as keyof BreakpointStyling];
    if (!entry) continue;

    const css = stylingToCSS(entry, true);
    const inner: Array<[string, CssDecls]> = [['', css]];
    if (type === 'Section') {
      // Padding set for a smaller screen replaces the inner one, it is not added to it
      const reset = Object.fromEntries(Object.keys(css).filter((p) => p.startsWith('padding-')).map((p) => [p, '0px']));
      inner.push([' > .pp-section-inner', reset]);
    }
    const scoped = (scope: string): string[] => [
      ...inner.map(([suffix, declarations]) => cssRule(`${scope}${selector}${suffix}`, declarations)),
      ...pseudoRules(`${scope}${selector}`, entry.pseudoStates),
    ].filter(Boolean);

    const inMedia = scoped('');
    if (inMedia.length) rules.push(`@media (max-width: ${maxWidth}px) {\n${inMedia.join('\n')}\n}`);
    if (options.simulate && name !== 'mobilePortrait') rules.push(...scoped(`.bp-${name} `));
  }

  const customCss = (props.metadata as { customCSS?: unknown } | undefined)?.customCSS;
  if (typeof customCss === 'string' && customCss) rules.push(customCss.replace(/%root%/g, selector));

  return rules.filter(Boolean).join('\n\n');
}

// ─── Shared CSS ────────────────────────────────────────────────────────

/** Text defaults of a page: of `body` on the public site, of the canvas in the builder */
export const PAGE_TEXT_CSS: CssDecls = {
  'font-family': "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  'line-height': '1.6',
  'color': '#0f172a',
  'font-feature-settings': "'rlig' 1, 'calt' 1",
};

/** Classes that blocks and rich text use. `scope` limits them to the builder's canvas */
export function contentCss(scope = ''): string {
  const s = scope ? `${scope} ` : '';
  return [
    `${s}.pp-wrap { display: inline-block; position: relative; }`,
    `${s}.pp-wrap-full { display: block; }`,
    `${s}.pp-rich ul { list-style: disc; padding-left: 1.5em; }`,
    `${s}.pp-rich ol { list-style: decimal; padding-left: 1.5em; }`,
    `${s}.pp-rich blockquote { border-left: 3px solid hsl(0 0% 89.8%); padding-left: 1em; }`,
    `${s}a.underline { text-decoration: underline; }`,
    `${s}a.text-blue-600 { color: oklch(54.6% 0.245 262.881); }`,
    `${s}a.text-blue-600:hover { color: oklch(42.4% 0.199 265.638); }`,
  ].join('\n');
}
