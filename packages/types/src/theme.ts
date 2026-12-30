// PagePress v0.0.31 - 2026-12-30
// The theme: its shape, its defaults, the breakpoints and the CSS it becomes.
// The API, the builder and the public renderer all take it from here

import { z } from 'zod';
import { HEADING_FONT_SIZES } from './typography.js';

// ─── Breakpoints ───────────────────────────────────────────────────────

export const BREAKPOINT_IDS = ['desktop', 'tablet', 'mobile', 'mobilePortrait'] as const;
export type BreakpointId = (typeof BREAKPOINT_IDS)[number];
export type NarrowBreakpointId = Exclude<BreakpointId, 'desktop'>;
/** The largest width of each narrow breakpoint. Desktop is the base and has none */
export type BreakpointWidths = Record<NarrowBreakpointId, number>;

export const BREAKPOINT_LABELS: Record<BreakpointId, string> = {
  desktop: 'Desktop',
  tablet: 'Tablet',
  mobile: 'Mobile',
  mobilePortrait: 'Mobile Portrait',
};

export const DEFAULT_BREAKPOINT_WIDTHS: BreakpointWidths = { tablet: 992, mobile: 768, mobilePortrait: 479 };

export interface ThemeBreakpoint {
  id: BreakpointId;
  label: string;
  maxWidth: number | null;
  minWidth: number;
}

export function themeBreakpoints(widths: BreakpointWidths): ThemeBreakpoint[] {
  const { tablet, mobile, mobilePortrait } = widths;
  return [
    { id: 'desktop', label: BREAKPOINT_LABELS.desktop, maxWidth: null, minWidth: tablet + 1 },
    { id: 'tablet', label: BREAKPOINT_LABELS.tablet, maxWidth: tablet, minWidth: mobile + 1 },
    { id: 'mobile', label: BREAKPOINT_LABELS.mobile, maxWidth: mobile, minWidth: mobilePortrait + 1 },
    { id: 'mobilePortrait', label: BREAKPOINT_LABELS.mobilePortrait, maxWidth: mobilePortrait, minWidth: 0 },
  ];
}

export function breakpointWidths(theme: Pick<Theme, 'breakpoints'>): BreakpointWidths {
  const widths = { ...DEFAULT_BREAKPOINT_WIDTHS };
  for (const { id, maxWidth } of theme.breakpoints) {
    if (id !== 'desktop' && maxWidth) widths[id] = maxWidth;
  }
  return widths;
}

// ─── Schema ────────────────────────────────────────────────────────────

/** Whether a text can stand in a CSS declaration without leaving it or loading a file */
function isCssText(text: string): boolean {
  return !/[{}<>;\\]|url\s*\(|@import/i.test(text);
}

const cssText = z.string().max(200).refine(isCssText, 'Braces, semicolons, url() and @import are not allowed');

const colorSchema = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,60}$/),
  name: z.string().max(100),
  value: cssText,
  category: z.enum(['primary', 'secondary', 'accent', 'neutral', 'custom']),
});

const responsiveSchema = z.strictObject({
  desktop: cssText,
  tablet: cssText.optional(),
  mobile: cssText.optional(),
  mobilePortrait: cssText.optional(),
});

const headingSizesSchema = z.strictObject({
  h1: responsiveSchema, h2: responsiveSchema, h3: responsiveSchema,
  h4: responsiveSchema, h5: responsiveSchema, h6: responsiveSchema,
});

const typographySchema = z.strictObject({
  fontFamily: z.strictObject({ heading: cssText, body: cssText }),
  baseFontSize: z.number().min(8).max(40),
  headingSizes: headingSizesSchema,
  // 0 while a value such as 0.9 is being typed; the CSS then uses the default
  bodyLineHeight: z.number().min(0).max(4),
  headingLineHeight: z.number().min(0).max(4),
});

const elementsSchema = z.strictObject({
  button: z.strictObject({ padding: cssText, borderRadius: cssText, fontSize: cssText }),
  link: z.strictObject({ color: cssText, hoverColor: cssText, textDecoration: cssText }),
  container: z.strictObject({ maxWidth: cssText, padding: cssText }),
  form: z.strictObject({ inputPadding: cssText, inputBorderRadius: cssText, inputBorderColor: cssText }),
});

const width = z.number().int().min(200).max(4000);

const breakpointsSchema = z.array(z.strictObject({
  id: z.enum(BREAKPOINT_IDS),
  label: z.string().max(50),
  maxWidth: width.nullable(),
  minWidth: z.number().int().min(0).max(4001),
})).superRefine((list, context) => {
  const widths = breakpointWidths({ breakpoints: list });
  if (!(widths.tablet > widths.mobile && widths.mobile > widths.mobilePortrait)) {
    context.addIssue({ code: 'custom', message: 'Tablet must be wider than mobile, and mobile wider than mobile portrait' });
  }
});

const spacingSchema = z.strictObject({
  base: z.number().min(1).max(64),
  scale: z.array(z.number().min(0).max(100)).max(40),
});

/** Name of a stored font file */
export const FONT_FILE_NAME = /^[a-f0-9-]{36}\.woff2$/;

const fontFaceSchema = z.strictObject({
  file: z.string().regex(FONT_FILE_NAME),
  /** `400`, or a range such as `100 900` for a variable font */
  weight: z.string().regex(/^[1-9]00( [1-9]00)?$/),
  style: z.enum(['normal', 'italic']),
  unicodeRange: z.string().regex(/^[U0-9A-Fa-f+\-?, ]{1,1000}$/).optional(),
});

export const fontFamilyName = z.string().trim().regex(/^[\p{L}\p{N} _-]{1,60}$/u, 'Letters, digits, spaces, - and _ only');

export const installedFontSchema = z.strictObject({
  id: z.string(),
  family: fontFamilyName,
  source: z.enum(['upload', 'google']),
  files: z.array(fontFaceSchema).min(1),
});

export type ThemeColor = z.infer<typeof colorSchema>;
export type ThemeTypography = z.infer<typeof typographySchema>;
export type ThemeElements = z.infer<typeof elementsSchema>;
export type ThemeSpacing = z.infer<typeof spacingSchema>;
export type InstalledFont = z.infer<typeof installedFontSchema>;
export type FontFace = z.infer<typeof fontFaceSchema>;

/** The current format of the stored theme */
export const THEME_VERSION = 2;

export interface Theme {
  version: number;
  colors: ThemeColor[];
  typography: ThemeTypography;
  elements: ThemeElements;
  breakpoints: ThemeBreakpoint[];
  spacing: ThemeSpacing;
  /** Fonts stored on this server. Only the font routes change the list */
  fonts: InstalledFont[];
}

/** What `PUT /theme` accepts. Each section may be sent in part */
export const themeUpdateSchema = z.strictObject({
  colors: z.array(colorSchema).max(100).optional(),
  typography: typographySchema.partial().optional(),
  elements: z.strictObject({
    button: elementsSchema.shape.button.partial(),
    link: elementsSchema.shape.link.partial(),
    container: elementsSchema.shape.container.partial(),
    form: elementsSchema.shape.form.partial(),
  }).partial().optional(),
  breakpoints: breakpointsSchema.optional(),
  spacing: spacingSchema.partial().optional(),
});

export type ThemeUpdate = z.infer<typeof themeUpdateSchema>;

// ─── Defaults ──────────────────────────────────────────────────────────

const size = (level: number) => ({ desktop: `${HEADING_FONT_SIZES[level]}px` });

/** A reference to a theme colour, as blocks and element styles store it */
export function colorRef(id: string): string {
  return `var(--pp-color-${id})`;
}

/** The ID of the theme colour a stored value refers to */
export function referencedColor(value: unknown): string | undefined {
  return typeof value === 'string' ? /^var\(--pp-color-([A-Za-z0-9_-]+)\)$/.exec(value.trim())?.[1] : undefined;
}

export const DEFAULT_THEME: Theme = {
  version: THEME_VERSION,
  colors: [
    { id: 'primary', name: 'Primary', value: '#3b82f6', category: 'primary' },
    { id: 'secondary', name: 'Secondary', value: '#64748b', category: 'secondary' },
    { id: 'accent', name: 'Accent', value: '#8b5cf6', category: 'accent' },
    { id: 'background', name: 'Background', value: '#ffffff', category: 'neutral' },
    { id: 'foreground', name: 'Foreground', value: '#0f172a', category: 'neutral' },
  ],
  typography: {
    fontFamily: { heading: 'system-ui', body: 'system-ui' },
    baseFontSize: 16,
    headingSizes: { h1: size(1), h2: size(2), h3: size(3), h4: size(4), h5: size(5), h6: size(6) },
    bodyLineHeight: 1.6,
    headingLineHeight: 1.2,
  },
  elements: {
    button: { padding: '0 16px', borderRadius: '6px', fontSize: '16px' },
    link: { color: colorRef('primary'), hoverColor: '#2563eb', textDecoration: 'none' },
    container: { maxWidth: '1200px', padding: '16px' },
    form: { inputPadding: '8px 12px', inputBorderRadius: '4px', inputBorderColor: '#e5e7eb' },
  },
  breakpoints: themeBreakpoints(DEFAULT_BREAKPOINT_WIDTHS),
  spacing: { base: 4, scale: [0.25, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 12, 16] },
  fonts: [],
};

// ─── Stored themes ─────────────────────────────────────────────────────

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Stored values over the defaults. A value of the wrong kind is ignored, unknown keys stay */
function overlay<T>(defaults: T, stored: unknown): T {
  if (Array.isArray(defaults)) return (Array.isArray(stored) ? stored : defaults) as T;
  if (!isObject(defaults)) return (typeof stored === typeof defaults ? stored : defaults) as T;
  if (!isObject(stored)) return defaults;
  const result: Json = { ...stored };
  for (const [key, value] of Object.entries(defaults)) result[key] = overlay(value, stored[key]);
  return result as T;
}

/** The widths of stored breakpoints. `mobileLandscape` is an old name of `mobile` */
function storedWidths(stored: unknown): BreakpointWidths {
  const widths = { ...DEFAULT_BREAKPOINT_WIDTHS };
  for (const entry of Array.isArray(stored) ? stored.filter(isObject) : []) {
    const id = entry.id === 'mobileLandscape' ? 'mobile' : entry.id;
    if ((id === 'tablet' || id === 'mobile' || id === 'mobilePortrait') && typeof entry.maxWidth === 'number' && entry.maxWidth > 0) {
      widths[id] = entry.maxWidth;
    }
  }
  return widths;
}

/** A complete theme from whatever is stored. Nothing is written back */
export function normalizeTheme(stored: unknown): Theme {
  const theme = overlay(DEFAULT_THEME, stored);
  const fonts = theme.fonts.filter((font) => installedFontSchema.safeParse(font).success);
  return {
    ...theme,
    colors: theme.colors.filter((color) => isObject(color) && typeof color.id === 'string' && typeof color.value === 'string'),
    breakpoints: themeBreakpoints(storedWidths(isObject(stored) ? stored.breakpoints : undefined)),
    fonts,
  };
}

/** Defaults that earlier versions stored. The public page never used them */
const OLD_DEFAULTS: Array<[section: 'typography' | 'elements', key: string, values: unknown[], next: unknown]> = [
  ['typography', 'headingSizes', [
    { h1: { desktop: '3rem' }, h2: { desktop: '2.25rem' }, h3: { desktop: '1.875rem' }, h4: { desktop: '1.5rem' }, h5: { desktop: '1.25rem' }, h6: { desktop: '1rem' } },
    {
      h1: { desktop: '3rem', tablet: '2.5rem', mobile: '2rem' }, h2: { desktop: '2.25rem', tablet: '2rem', mobile: '1.75rem' },
      h3: { desktop: '1.875rem', tablet: '1.5rem', mobile: '1.25rem' }, h4: { desktop: '1.5rem', tablet: '1.25rem', mobile: '1.125rem' },
      h5: { desktop: '1.25rem', tablet: '1.125rem', mobile: '1rem' }, h6: { desktop: '1rem', tablet: '1rem', mobile: '0.875rem' },
    },
  ], DEFAULT_THEME.typography.headingSizes],
  ['elements', 'button', [
    { padding: '12px 24px', borderRadius: '6px', fontSize: '14px' },
    { padding: '0.75rem 1.5rem', borderRadius: '0.375rem', fontSize: '1rem' },
  ], DEFAULT_THEME.elements.button],
  ['elements', 'link', [{ color: '#3b82f6', hoverColor: '#2563eb', textDecoration: 'none' }], DEFAULT_THEME.elements.link],
  ['elements', 'container', [
    { maxWidth: '1280px', padding: '16px' },
    { maxWidth: '1280px', padding: '1rem' },
  ], DEFAULT_THEME.elements.container],
];

/** The same content, whatever the order of the keys */
function sameValue(a: unknown, b: unknown): boolean {
  if (!isObject(a) || !isObject(b)) return a === b;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => sameValue(a[key], b[key]));
}

/**
 * Bring a stored theme to the current format, once. Settings nobody has changed take the new
 * defaults, so that pages do not change now that the theme applies to them.
 * Returns undefined if there is nothing to do
 */
export function upgradeStoredTheme(stored: unknown): Json | undefined {
  if (!isObject(stored) || stored.version === THEME_VERSION) return undefined;
  const result: Json = { ...stored, version: THEME_VERSION };

  for (const [section, key, values, next] of OLD_DEFAULTS) {
    const group = result[section];
    if (isObject(group) && values.some((old) => sameValue(old, group[key]))) {
      result[section] = { ...group, [key]: next };
    }
  }

  if (Array.isArray(stored.breakpoints)) {
    const widths = storedWidths(stored.breakpoints);
    // The other old default, which no stylesheet ever used
    const unused = widths.tablet === 1023 && widths.mobile === 767 && widths.mobilePortrait === 479;
    result.breakpoints = themeBreakpoints(unused ? DEFAULT_BREAKPOINT_WIDTHS : widths);
  }
  return result;
}

// ─── CSS ───────────────────────────────────────────────────────────────

/** A stored value that cannot end its declaration or load a file */
function safe(value: unknown, fallback: unknown): string {
  const text = String(value ?? '').trim();
  return text && isCssText(text) ? text : String(fallback);
}

const SYSTEM_STACK = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

/** A stored family name as a `font-family` value with fallbacks */
export function fontStack(family: string): string {
  const name = safe(family, 'system-ui');
  if (name === 'system-ui') return SYSTEM_STACK;
  // Already a list of families
  if (name.includes(',')) return name;
  return `"${name.replace(/["']/g, '')}", ${SYSTEM_STACK}`;
}

/** `--pp-space-0-25` for the multiplier 0.25 */
export function spaceVariable(multiplier: number): string {
  return `--pp-space-${String(multiplier).replace('.', '-')}`;
}

type Vars = Array<[name: string, value: string]>;

function themeVariables(theme: Theme): Vars {
  const { typography, elements, spacing } = theme;
  const base = DEFAULT_THEME.elements;
  const vars: Vars = [
    // Every variable that blocks use exists, even if the colour was removed
    ...DEFAULT_THEME.colors.map((c): [string, string] => [`--pp-color-${c.id}`, c.value]),
    ...theme.colors
      .filter((c) => /^[A-Za-z0-9_-]+$/.test(c.id))
      .map((c): [string, string] => [`--pp-color-${c.id}`, safe(c.value, 'transparent')]),
    ['--pp-font-heading', fontStack(typography.fontFamily.heading)],
    ['--pp-font-body', fontStack(typography.fontFamily.body)],
    ['--pp-font-size-base', `${Number(typography.baseFontSize) || 16}px`],
    ['--pp-line-height-body', String(Number(typography.bodyLineHeight) || 1.6)],
    ['--pp-line-height-heading', String(Number(typography.headingLineHeight) || 1.2)],
    ...([1, 2, 3, 4, 5, 6] as const).map((level): [string, string] => [
      `--pp-font-size-h${level}`,
      safe(typography.headingSizes[`h${level}`]?.desktop, `${HEADING_FONT_SIZES[level]}px`),
    ]),
    ['--pp-button-padding', safe(elements.button.padding, base.button.padding)],
    ['--pp-button-radius', safe(elements.button.borderRadius, base.button.borderRadius)],
    ['--pp-button-font-size', safe(elements.button.fontSize, base.button.fontSize)],
    ['--pp-link-color', safe(elements.link.color, base.link.color)],
    ['--pp-link-hover-color', safe(elements.link.hoverColor, base.link.hoverColor)],
    ['--pp-link-decoration', safe(elements.link.textDecoration, base.link.textDecoration)],
    ['--pp-container-width', safe(elements.container.maxWidth, base.container.maxWidth)],
    ['--pp-container-padding', safe(elements.container.padding, base.container.padding)],
    ['--pp-input-padding', safe(elements.form.inputPadding, base.form.inputPadding)],
    ['--pp-input-radius', safe(elements.form.inputBorderRadius, base.form.inputBorderRadius)],
    ['--pp-input-border-color', safe(elements.form.inputBorderColor, base.form.inputBorderColor)],
    ...spacing.scale.map((m): [string, string] => [spaceVariable(m), `${spacing.base * m}px`]),
  ];
  return [...new Map(vars)];
}

function block(selector: string, declarations: Vars): string {
  return `${selector} {\n${declarations.map(([name, value]) => `  ${name}: ${value};`).join('\n')}\n}`;
}

/** Heading sizes of one narrow breakpoint */
function headingOverrides(theme: Theme, id: NarrowBreakpointId): Vars {
  return ([1, 2, 3, 4, 5, 6] as const).flatMap((level): Vars => {
    const value = theme.typography.headingSizes[`h${level}`]?.[id];
    return value && isCssText(value) ? [[`--pp-font-size-h${level}`, value]] : [];
  });
}

/** `@font-face` rules of the fonts stored on this server */
export function fontFaceCss(fonts: InstalledFont[]): string {
  return fonts.flatMap((font) => font.files.map((face) => block('@font-face', [
    ['font-family', `"${font.family.replace(/["'\\{};]/g, '')}"`],
    ['src', `url("/fonts/${face.file}") format("woff2")`],
    ['font-weight', face.weight],
    ['font-style', face.style],
    ['font-display', 'swap'],
    ...(face.unicodeRange ? [['unicode-range', face.unicodeRange] as [string, string]] : []),
  ]))).join('\n');
}

/** The file of the text font, which the page asks for before anything needs it */
export function mainFontFile(theme: Theme): string | undefined {
  const body = theme.typography.fontFamily.body.replace(/["']/g, '').split(',')[0]?.trim();
  const faces = theme.fonts.find((font) => font.family === body)?.files.filter((face) => {
    const [from, to = from] = face.weight.split(' ').map(Number);
    return face.style === 'normal' && from! <= 400 && to! >= 400;
  });
  // Of the subsets, the one with the basic Latin letters
  return (faces?.find((face) => !face.unicodeRange || /U\+0000/i.test(face.unicodeRange)) ?? faces?.[0])?.file;
}

export interface ThemeCssOptions {
  /** Limit the element styles to this selector: the builder's canvas */
  scope?: string;
  /** Also write the `.bp-*` rules, which the builder uses to imitate a narrow screen */
  simulate?: boolean;
}

/**
 * The theme as CSS variables and element styles. The element styles have no specificity,
 * so every setting of a block wins over them
 */
export function themeToCss(theme: Theme, options: ThemeCssOptions = {}): string {
  const { scope, simulate } = options;
  const surface = scope ?? 'body';
  const inside = scope ? `:where(${scope}) ` : '';
  const rule = (selector: string, declarations: Vars) => block(`${inside}:where(${selector})`, declarations);

  const text = block(scope ?? ':where(body)', [
    ['font-family', 'var(--pp-font-body)'],
    ['font-size', 'var(--pp-font-size-base)'],
    ['line-height', 'var(--pp-line-height-body)'],
    ['color', 'var(--pp-color-foreground)'],
    ['background-color', 'var(--pp-color-background)'],
    ['font-feature-settings', "'rlig' 1, 'calt' 1"],
  ]);

  const elementRules = [
    rule('h1, h2, h3, h4, h5, h6', [['font-family', 'var(--pp-font-heading)'], ['line-height', 'var(--pp-line-height-heading)']]),
    ...[1, 2, 3, 4, 5, 6].map((level) => rule(`h${level}`, [['font-size', `var(--pp-font-size-h${level})`]])),
    rule('a', [['color', 'var(--pp-link-color)'], ['text-decoration', 'var(--pp-link-decoration)']]),
    rule('a:hover', [['color', 'var(--pp-link-hover-color)']]),
    rule('button, input[type="submit"], input[type="button"]', [
      ['padding', 'var(--pp-button-padding)'],
      ['border-radius', 'var(--pp-button-radius)'],
      ['font-size', 'var(--pp-button-font-size)'],
    ]),
    rule('input:not([type="checkbox"], [type="radio"], [type="submit"], [type="button"]), textarea, select', [
      ['padding', 'var(--pp-input-padding)'],
      ['border', '1px solid var(--pp-input-border-color)'],
      ['border-radius', 'var(--pp-input-radius)'],
    ]),
  ].join('\n');

  const widths = breakpointWidths(theme);
  const responsive = (['tablet', 'mobile', 'mobilePortrait'] as const).flatMap((id) => {
    const vars = headingOverrides(theme, id);
    if (!vars.length) return [];
    const media = `@media (max-width: ${widths[id]}px) {\n${block(scope ?? ':root', vars)}\n}`;
    return simulate ? [media, block(`${surface} .bp-${id}`, vars)] : [media];
  });

  return [
    fontFaceCss(theme.fonts),
    block(':root', themeVariables(theme)),
    ...responsive,
    text,
    // Above the reset of the admin's stylesheet, below the classes of the editor's own buttons
    scope ? `@layer components {\n${elementRules}\n}` : elementRules,
  ].filter(Boolean).join('\n\n');
}

// ─── Google Fonts ──────────────────────────────────────────────────────

/** The fonts that can be installed by name. Others are uploaded as files */
export const GOOGLE_FONTS = [
  'Inter', 'Roboto', 'Open Sans', 'Lato', 'Montserrat', 'Poppins', 'Source Sans 3', 'Raleway', 'Nunito',
  'Work Sans', 'DM Sans', 'Rubik', 'Oswald', 'Merriweather', 'Playfair Display', 'Lora', 'PT Serif',
  'Libre Baskerville', 'JetBrains Mono', 'Fira Code',
] as const;
