// PagePress v0.0.30 - 2026-12-30
// Converts AdvancedStyling JSON to CSS. The builder and the public renderer both use it

/** Declarations of one CSS rule, by property name */
export type CssDecls = Record<string, string>;

/** A length from stored settings, with "px" added to a bare number. 0 is a value */
export function ensureUnit(value: unknown): string | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? `${value}px` : undefined;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return /^-?(\d+|\d*\.\d+)$/.test(trimmed) ? `${trimmed}px` : trimmed;
}

// ─── Type Definitions (mirroring frontend types) ───────────────────────

interface GradientStop {
  color: string;
  position: number;
}

interface GradientSettings {
  type: 'linear' | 'radial';
  angle?: number;
  shape?: 'circle' | 'ellipse';
  stops: GradientStop[];
}

interface BackgroundImageSettings {
  url: string;
  size: 'cover' | 'contain' | 'auto' | 'custom';
  customWidth?: string;
  customHeight?: string;
  position: string;
  customX?: string;
  customY?: string;
  repeat: string;
  attachment: string;
}

interface BackgroundSettings {
  type: 'none' | 'color' | 'gradient' | 'image' | 'video';
  color?: string;
  gradient?: GradientSettings;
  image?: BackgroundImageSettings;
}

interface BorderSide {
  width: number;
  style: string;
  color: string;
}

interface BorderRadius {
  topLeft: string;
  topRight: string;
  bottomRight: string;
  bottomLeft: string;
  linked: boolean;
}

interface BorderSettings {
  top: BorderSide;
  right: BorderSide;
  bottom: BorderSide;
  left: BorderSide;
  linked: boolean;
  radius: BorderRadius;
}

interface TextShadow {
  id: string;
  x: number;
  y: number;
  blur: number;
  color: string;
}

interface TypographySettings {
  fontFamily: string;
  fontSize: string;
  fontWeight: number | string;
  fontStyle: string;
  lineHeight: string;
  letterSpacing: string;
  wordSpacing: string;
  textAlign: string;
  textTransform: string;
  textDecoration: string;
  textDecorationStyle?: string;
  textDecorationColor?: string;
  textShadow?: TextShadow[];
  color: string;
}

interface PositionSettings {
  position: string;
  top?: string;
  right?: string;
  bottom?: string;
  left?: string;
  zIndex?: number;
}

interface SpacingValue {
  top: string;
  right: string;
  bottom: string;
  left: string;
  linked: boolean;
}

interface DimensionsSettings {
  width: string;
  height: string;
  minWidth: string;
  maxWidth: string;
  minHeight: string;
  maxHeight: string;
}

interface FlexSettings {
  direction: string;
  wrap: string;
  justifyContent: string;
  alignItems: string;
  alignContent: string;
  gap: string;
  rowGap: string;
  columnGap: string;
}

interface FlexItemSettings {
  order: number;
  flexGrow: number;
  flexShrink: number;
  flexBasis: string;
  alignSelf: string;
}

interface LayoutSettings {
  display: string;
  position: PositionSettings;
  dimensions: DimensionsSettings;
  margin: SpacingValue;
  padding: SpacingValue;
  overflow: string;
  overflowX?: string;
  overflowY?: string;
  flex?: FlexSettings;
  flexItem?: FlexItemSettings;
}

interface TransformSettings {
  translateX: string;
  translateY: string;
  translateZ: string;
  rotateX: number;
  rotateY: number;
  rotateZ: number;
  scaleX: number;
  scaleY: number;
  skewX: number;
  skewY: number;
  perspective: string;
  originX: string;
  originXCustom?: string;
  originY: string;
  originYCustom?: string;
}

interface TransitionSettings {
  enabled: boolean;
  property: string;
  customProperty?: string;
  duration: number;
  timingFunction: string;
  cubicBezier?: [number, number, number, number];
  delay: number;
}

interface FilterSettings {
  blur: number;
  brightness: number;
  contrast: number;
  grayscale: number;
  saturate: number;
  hueRotate: number;
  invert: number;
  sepia: number;
  opacity: number;
}

interface BackdropFilterSettings {
  enabled: boolean;
  blur: number;
  brightness: number;
  contrast: number;
  grayscale: number;
  saturate: number;
}

export interface BoxShadow {
  id: string;
  inset: boolean;
  x: number;
  y: number;
  blur: number;
  spread: number;
  color: string;
}

export const BLEND_MODES = [
  'normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn',
  'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity',
] as const;

export interface EffectSettings {
  mixBlendMode: string;
  backgroundBlendMode: string;
  clipPath: string;
  aspectRatio: string;
  /** The name of an area of a grid around the element */
  gridArea: string;
}

export interface AdvancedStyling {
  layout?: Partial<LayoutSettings>;
  background?: Partial<BackgroundSettings>;
  border?: Partial<BorderSettings>;
  typography?: Partial<TypographySettings>;
  transform?: Partial<TransformSettings>;
  transition?: Partial<TransitionSettings>;
  filter?: Partial<FilterSettings>;
  backdropFilter?: Partial<BackdropFilterSettings>;
  boxShadow?: BoxShadow[];
  effects?: Partial<EffectSettings>;
}

type PseudoClass =
  | 'default' | 'hover' | 'active' | 'focus' | 'focus-within'
  | 'focus-visible' | 'visited' | 'disabled'
  | 'first-child' | 'last-child' | 'before' | 'after';

export type PseudoStateStyling = Partial<Record<PseudoClass, Partial<AdvancedStyling>>>;

interface BreakpointEntry extends Partial<AdvancedStyling> {
  pseudoStates?: PseudoStateStyling;
}

export type BreakpointStyling = {
  desktop?: BreakpointEntry;
  tablet?: BreakpointEntry;
  mobile?: BreakpointEntry;
  mobilePortrait?: BreakpointEntry;
};

// ─── Style Generation Functions ────────────────────────────────────────

function generateLayoutCSS(layout: Partial<LayoutSettings>): CssDecls {
  const css: CssDecls = {};

  if (layout.display) css['display'] = layout.display;

  if (layout.position) {
    const pos = layout.position;
    if (pos.position) css['position'] = pos.position;
    for (const side of ['top', 'right', 'bottom', 'left'] as const) {
      const offset = ensureUnit(pos[side]);
      if (offset !== undefined) css[side] = offset;
    }
    if (pos.zIndex !== undefined) css['z-index'] = String(pos.zIndex);
  }

  // Only values that are not set are left out: zero must be able to override
  const dim = layout.dimensions;
  const lengths: Array<[string, unknown]> = [
    ['width', dim?.width],
    ['height', dim?.height],
    ['min-width', dim?.minWidth],
    ['max-width', dim?.maxWidth],
    ['min-height', dim?.minHeight],
    ['max-height', dim?.maxHeight],
  ];
  for (const side of ['top', 'right', 'bottom', 'left'] as const) {
    lengths.push([`margin-${side}`, layout.margin?.[side]], [`padding-${side}`, layout.padding?.[side]]);
  }
  for (const [property, value] of lengths) {
    const length = ensureUnit(value);
    if (length !== undefined) css[property] = length;
  }

  if (layout.overflow) css['overflow'] = layout.overflow;
  if (layout.overflowX) css['overflow-x'] = layout.overflowX;
  if (layout.overflowY) css['overflow-y'] = layout.overflowY;

  if (layout.display === 'flex' && layout.flex) {
    const f = layout.flex;
    if (f.direction) css['flex-direction'] = f.direction;
    if (f.wrap) css['flex-wrap'] = f.wrap;
    if (f.justifyContent) css['justify-content'] = f.justifyContent;
    if (f.alignItems) css['align-items'] = f.alignItems;
    if (f.alignContent) css['align-content'] = f.alignContent;
    for (const [property, value] of [['gap', f.gap], ['row-gap', f.rowGap], ['column-gap', f.columnGap]] as const) {
      const length = ensureUnit(value);
      if (length !== undefined) css[property] = length;
    }
  }

  if (layout.flexItem) {
    const fi = layout.flexItem;
    if (fi.order !== undefined) css['order'] = String(fi.order);
    if (fi.flexGrow !== undefined) css['flex-grow'] = String(fi.flexGrow);
    if (fi.flexShrink !== undefined) css['flex-shrink'] = String(fi.flexShrink);
    if (fi.flexBasis) css['flex-basis'] = fi.flexBasis;
    if (fi.alignSelf) css['align-self'] = fi.alignSelf;
  }

  return css;
}

export function generateGradientCSS(gradient: GradientSettings): string {
  const stops = gradient.stops
    .map((stop) => `${stop.color} ${stop.position}%`)
    .join(', ');
  if (gradient.type === 'linear') {
    return `linear-gradient(${gradient.angle || 180}deg, ${stops})`;
  }
  return `radial-gradient(${gradient.shape || 'circle'}, ${stops})`;
}

function generateBackgroundCSS(background: Partial<BackgroundSettings>): CssDecls {
  const css: CssDecls = {};

  if (background.type === 'color' && background.color) {
    css['background-color'] = background.color;
  }

  if (background.type === 'gradient' && background.gradient) {
    css['background'] = generateGradientCSS(background.gradient);
  }

  if (background.type === 'image' && background.image) {
    const img = background.image;
    css['background-image'] = `url(${img.url})`;
    if (img.size === 'custom') {
      css['background-size'] = `${img.customWidth || 'auto'} ${img.customHeight || 'auto'}`;
    } else {
      css['background-size'] = img.size;
    }
    if (img.position === 'custom') {
      css['background-position'] = `${img.customX || '50%'} ${img.customY || '50%'}`;
    } else {
      css['background-position'] = img.position.replace('-', ' ');
    }
    css['background-repeat'] = img.repeat;
    css['background-attachment'] = img.attachment;
  }

  return css;
}

function generateBorderCSS(border: Partial<BorderSettings>, override: boolean): CssDecls {
  const css: CssDecls = {};

  for (const side of ['top', 'right', 'bottom', 'left'] as const) {
    const line = border[side];
    if (!line) continue;
    if (line.width > 0 && line.style !== 'none') css[`border-${side}`] = `${line.width}px ${line.style} ${line.color}`;
    // A smaller breakpoint or a state can take a border away
    else if (override) css[`border-${side}`] = 'none';
  }

  if (border.radius) {
    const r = border.radius;
    const corners = [r.topLeft, r.topRight, r.bottomRight, r.bottomLeft].map((c) => ensureUnit(c) ?? '0px');
    if (override || corners.some((c) => c !== '0px')) css['border-radius'] = corners.join(' ');
  }

  return css;
}

function generateTypographyCSS(typography: Partial<TypographySettings>): CssDecls {
  const css: CssDecls = {};

  if (typography.fontFamily) css['font-family'] = typography.fontFamily;
  if (typography.fontSize) css['font-size'] = typography.fontSize;
  if (typography.fontWeight) css['font-weight'] = String(typography.fontWeight);
  if (typography.fontStyle) css['font-style'] = typography.fontStyle;
  if (typography.lineHeight) css['line-height'] = typography.lineHeight;
  if (typography.letterSpacing) css['letter-spacing'] = typography.letterSpacing;
  if (typography.wordSpacing) css['word-spacing'] = typography.wordSpacing;
  if (typography.textAlign) css['text-align'] = typography.textAlign;
  if (typography.textTransform) css['text-transform'] = typography.textTransform;
  if (typography.textDecoration === 'none') css['text-decoration'] = 'none';
  else if (typography.textDecoration) {
    let decoration = typography.textDecoration;
    if (typography.textDecorationStyle) decoration += ` ${typography.textDecorationStyle}`;
    if (typography.textDecorationColor) decoration += ` ${typography.textDecorationColor}`;
    css['text-decoration'] = decoration;
  }
  if (typography.color) css['color'] = typography.color;

  if (typography.textShadow && typography.textShadow.length > 0) {
    css['text-shadow'] = typography.textShadow
      .map((s) => `${s.x}px ${s.y}px ${s.blur}px ${s.color}`)
      .join(', ');
  }

  return css;
}

function generateTransformCSS(transform: Partial<TransformSettings>): string | null {
  const transforms: string[] = [];

  if (transform.translateX && transform.translateX !== '0') transforms.push(`translateX(${transform.translateX})`);
  if (transform.translateY && transform.translateY !== '0') transforms.push(`translateY(${transform.translateY})`);
  if (transform.translateZ && transform.translateZ !== '0') transforms.push(`translateZ(${transform.translateZ})`);

  if (transform.rotateX && transform.rotateX !== 0) transforms.push(`rotateX(${transform.rotateX}deg)`);
  if (transform.rotateY && transform.rotateY !== 0) transforms.push(`rotateY(${transform.rotateY}deg)`);
  if (transform.rotateZ && transform.rotateZ !== 0) transforms.push(`rotateZ(${transform.rotateZ}deg)`);

  if (transform.scaleX !== undefined && transform.scaleX !== 1) transforms.push(`scaleX(${transform.scaleX})`);
  if (transform.scaleY !== undefined && transform.scaleY !== 1) transforms.push(`scaleY(${transform.scaleY})`);

  if (transform.skewX && transform.skewX !== 0) transforms.push(`skewX(${transform.skewX}deg)`);
  if (transform.skewY && transform.skewY !== 0) transforms.push(`skewY(${transform.skewY}deg)`);

  if (transform.perspective && transform.perspective !== 'none') transforms.push(`perspective(${transform.perspective})`);

  return transforms.length > 0 ? transforms.join(' ') : null;
}

function generateTransitionCSS(transition: Partial<TransitionSettings>): string {
  if (!transition.enabled) return '';
  const property = transition.property === 'custom'
    ? (transition.customProperty || 'all')
    : (transition.property || 'all');
  const duration = transition.duration || 300;
  const delay = transition.delay || 0;
  let timing: string = transition.timingFunction || 'ease';
  if (transition.timingFunction === 'cubic-bezier' && transition.cubicBezier) {
    timing = `cubic-bezier(${transition.cubicBezier.join(', ')})`;
  }
  return `${property} ${duration}ms ${timing} ${delay}ms`;
}

function generateFilterCSS(filter: Partial<FilterSettings>): string | null {
  const parts: string[] = [];
  if (filter.blur && filter.blur > 0) parts.push(`blur(${filter.blur}px)`);
  if (filter.brightness !== undefined && filter.brightness !== 100) parts.push(`brightness(${filter.brightness}%)`);
  if (filter.contrast !== undefined && filter.contrast !== 100) parts.push(`contrast(${filter.contrast}%)`);
  if (filter.grayscale && filter.grayscale > 0) parts.push(`grayscale(${filter.grayscale}%)`);
  if (filter.saturate !== undefined && filter.saturate !== 100) parts.push(`saturate(${filter.saturate}%)`);
  if (filter.hueRotate && filter.hueRotate !== 0) parts.push(`hue-rotate(${filter.hueRotate}deg)`);
  if (filter.invert && filter.invert > 0) parts.push(`invert(${filter.invert}%)`);
  if (filter.sepia && filter.sepia > 0) parts.push(`sepia(${filter.sepia}%)`);
  if (filter.opacity !== undefined && filter.opacity < 100) parts.push(`opacity(${filter.opacity}%)`);
  return parts.length > 0 ? parts.join(' ') : null;
}

function generateBackdropFilterCSS(backdrop: Partial<BackdropFilterSettings>): string | null {
  if (!backdrop.enabled) return null;
  const parts: string[] = [];
  if (backdrop.blur && backdrop.blur > 0) parts.push(`blur(${backdrop.blur}px)`);
  if (backdrop.brightness !== undefined && backdrop.brightness !== 100) parts.push(`brightness(${backdrop.brightness}%)`);
  if (backdrop.contrast !== undefined && backdrop.contrast !== 100) parts.push(`contrast(${backdrop.contrast}%)`);
  if (backdrop.grayscale && backdrop.grayscale > 0) parts.push(`grayscale(${backdrop.grayscale}%)`);
  if (backdrop.saturate !== undefined && backdrop.saturate !== 100) parts.push(`saturate(${backdrop.saturate}%)`);
  return parts.length > 0 ? parts.join(' ') : null;
}

export function generateBoxShadowCSS(shadows: BoxShadow[]): string | null {
  if (!shadows || shadows.length === 0) return null;
  return shadows
    .map((s) => `${s.inset ? 'inset ' : ''}${s.x}px ${s.y}px ${s.blur}px ${s.spread}px ${s.color}`)
    .join(', ');
}

/**
 * Generate CSS properties from AdvancedStyling object
 */
/** Text of a setting that cannot end its declaration or rule */
const plain = (value: unknown): string => (typeof value === 'string' ? value.replace(/[{}<>;]/g, '').trim() : '');

function generateEffectsCSS(effects: Partial<EffectSettings>): CssDecls {
  const css: CssDecls = {};
  for (const [property, value] of [
    ['mix-blend-mode', effects.mixBlendMode],
    ['background-blend-mode', effects.backgroundBlendMode],
    ['clip-path', effects.clipPath],
    ['aspect-ratio', effects.aspectRatio],
    ['grid-area', effects.gridArea],
  ] as const) {
    const text = plain(value);
    if (text) css[property] = text;
  }
  return css;
}

export function stylingToCSS(styling?: Partial<AdvancedStyling>, override = false): CssDecls {
  if (!styling) return {};
  const css: CssDecls = {};

  if (styling.layout) Object.assign(css, generateLayoutCSS(styling.layout));
  if (styling.background) Object.assign(css, generateBackgroundCSS(styling.background));
  if (styling.border) Object.assign(css, generateBorderCSS(styling.border, override));
  if (styling.typography) Object.assign(css, generateTypographyCSS(styling.typography));

  if (styling.transform) {
    const t = generateTransformCSS(styling.transform);
    if (t) {
      css['transform'] = t;
      const originX = styling.transform.originX === 'custom'
        ? styling.transform.originXCustom || 'center'
        : styling.transform.originX || 'center';
      const originY = styling.transform.originY === 'custom'
        ? styling.transform.originYCustom || 'center'
        : styling.transform.originY || 'center';
      css['transform-origin'] = `${originX} ${originY}`;
    } else if (override) {
      css['transform'] = 'none';
    }
  }

  if (styling.transition?.enabled) {
    const t = generateTransitionCSS(styling.transition);
    if (t) css['transition'] = t;
  }

  if (styling.filter) {
    const f = generateFilterCSS(styling.filter);
    if (f) css['filter'] = f;
    else if (override) css['filter'] = 'none';
  }

  if (styling.backdropFilter) {
    const bf = generateBackdropFilterCSS(styling.backdropFilter);
    if (bf) {
      css['backdrop-filter'] = bf;
      css['-webkit-backdrop-filter'] = bf;
    }
  }

  if (styling.boxShadow) {
    const bs = generateBoxShadowCSS(styling.boxShadow);
    if (bs) css['box-shadow'] = bs;
    else if (override) css['box-shadow'] = 'none';
  }

  if (styling.effects) Object.assign(css, generateEffectsCSS(styling.effects));

  return css;
}

/** `selector { declarations }`, or nothing if there are none */
export function cssRule(selector: string, css: CssDecls): string {
  const declarations = Object.entries(css)
    .map(([property, value]) => `  ${property}: ${value};`)
    .join('\n');
  return declarations ? `${selector} {\n${declarations}\n}` : '';
}

const PSEUDO_SELECTORS: Record<Exclude<PseudoClass, 'default'>, string> = {
  'hover': ':hover',
  'active': ':active',
  'focus': ':focus',
  'focus-within': ':focus-within',
  'focus-visible': ':focus-visible',
  'visited': ':visited',
  'disabled': ':disabled',
  'first-child': ':first-child',
  'last-child': ':last-child',
  'before': '::before',
  'after': '::after',
};

export function pseudoRules(selector: string, states: PseudoStateStyling | undefined): string[] {
  return Object.entries(states ?? {}).flatMap(([state, styling]) => {
    const pseudo = PSEUDO_SELECTORS[state as Exclude<PseudoClass, 'default'>];
    if (!pseudo || !styling) return [];
    return cssRule(`${selector}${pseudo}`, stylingToCSS(styling, true)) || [];
  });
}
