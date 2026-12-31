// PagePress v0.0.46 - 2026-12-31
// The one place that turns an element and its styling into CSS, for the builder and the public site.
// The rules of a block come from @pagepress/blocks

import { NARROW_BREAKPOINTS, narrowLevel, type StyleBag } from './cascade.js';
import {
  cssRule,
  pseudoRules,
  stylingToCSS,
  type AdvancedStyling,
  type BreakpointStyling,
  type CssDecls,
  type PseudoStateStyling,
} from './styles.js';
import { DEFAULT_BREAKPOINT_WIDTHS, type BreakpointWidths } from './theme.js';

/** The CSS of a block: the element itself and its parts, whose key is appended to its selector */
export interface BlockRules {
  root: CssDecls;
  parts?: Record<string, CssDecls>;
  /** Rules for narrower screens. They come before the element's own styling, which wins */
  media?: Partial<Record<'tablet' | 'mobile', { root?: CssDecls; parts?: Record<string, CssDecls> }>>;
}

export interface ElementCssOptions {
  /** The theme's breakpoint widths */
  breakpoints?: BreakpointWidths;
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
 * All CSS of one element: the look of its block (`block`), then its advanced styling, which wins
 * property by property, then states, breakpoints and custom CSS
 */
export function composeElementCss(
  selector: string,
  block: BlockRules,
  type: string,
  props: Record<string, unknown>,
  options: ElementCssOptions = {},
): string {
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
  const widthsForBlock = options.breakpoints ?? DEFAULT_BREAKPOINT_WIDTHS;
  for (const name of ['tablet', 'mobile'] as const) {
    const narrow = block.media?.[name];
    if (!narrow) continue;
    const scoped = (scope: string) => [
      cssRule(`${scope}${selector}`, narrow.root ?? {}),
      ...Object.entries(narrow.parts ?? {}).map(([suffix, css]) => cssRule(`${scope}${selector}${suffix}`, css)),
    ].filter(Boolean);
    const inMedia = scoped('');
    if (inMedia.length) rules.push(`@media (max-width: ${widthsForBlock[name]}px) {\n${inMedia.join('\n')}\n}`);
    if (options.simulate) rules.push(...scoped(`.bp-${name} `));
  }
  rules.push(cssRule(selector, own));
  rules.push(...pseudoRules(selector, props.pseudoStateStyling as PseudoStateStyling | undefined));

  const widths = options.breakpoints ?? DEFAULT_BREAKPOINT_WIDTHS;
  const bag: StyleBag = {
    advancedStyling: props.advancedStyling as Partial<AdvancedStyling> | undefined,
    pseudoStateStyling: props.pseudoStateStyling as PseudoStateStyling | undefined,
    breakpointStyling: props.breakpointStyling as BreakpointStyling | undefined,
  };
  for (const name of NARROW_BREAKPOINTS) {
    const own = bag.breakpointStyling?.[name];
    if (!own) continue;

    // A screen gets the values of the larger screens too, so that each media query is complete.
    // Only what this screen sets itself is needed for the section's inner box below
    const level = narrowLevel(bag, name);
    const css = stylingToCSS(level.base, true);
    const inner: Array<[string, CssDecls]> = [['', css]];
    if (type === 'Section') {
      // Padding set for a smaller screen replaces the inner one, it is not added to it
      const ownCss = stylingToCSS(own, true);
      const reset = Object.fromEntries(Object.keys(ownCss).filter((p) => p.startsWith('padding-')).map((p) => [p, '0px']));
      inner.push([' > .pp-section-inner', reset]);
    }
    const scoped = (scope: string): string[] => [
      ...inner.map(([suffix, declarations]) => cssRule(`${scope}${selector}${suffix}`, declarations)),
      ...pseudoRules(`${scope}${selector}`, level.states),
    ].filter(Boolean);

    const inMedia = scoped('');
    if (inMedia.length) rules.push(`@media (max-width: ${widths[name]}px) {\n${inMedia.join('\n')}\n}`);
    if (options.simulate) rules.push(...scoped(`.bp-${name} `));
  }

  const customCss = (props.metadata as { customCSS?: unknown } | undefined)?.customCSS;
  if (typeof customCss === 'string' && customCss) rules.push(customCss.replace(/%root%/g, selector));

  return rules.filter(Boolean).join('\n\n');
}
