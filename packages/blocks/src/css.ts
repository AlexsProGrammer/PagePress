// The CSS of an element by the name of its block

import { composeElementCss, stylingToCSS, type ElementCssOptions } from '@pagepress/types';
import type { Props } from './define.js';
import { getBlock } from './registry.js';

/** Styling settings as CSS declarations */
export const styleToCss = stylingToCSS;

export function elementCss(selector: string, type: string, props: Props, options: ElementCssOptions = {}): string {
  const block = getBlock(type)?.css(props, options.isRoot ?? false) ?? { root: {} };
  return composeElementCss(selector, block, type, props, options);
}

export type { ElementCssOptions };
