// Helpers for the CSS rules of the blocks

import { ensureUnit, type CssDecls } from '@pagepress/types';
import { z } from 'zod';
import type { Props } from './define.js';

/** A stored value as CSS. It cannot end its declaration or its rule */
export function value(input: unknown): string | undefined {
  if (typeof input !== 'string' && typeof input !== 'number') return undefined;
  const text = String(input).replace(/[{}<>;]/g, '').trim();
  return text || undefined;
}

export function length(input: unknown): string | undefined {
  return value(ensureUnit(input));
}

/** Declarations without the ones that have no value */
export function decls(entries: Record<string, string | undefined>): CssDecls {
  return Object.fromEntries(Object.entries(entries).filter((e): e is [string, string] => e[1] !== undefined));
}

/** `padding-top` and so on. A side of its own wins over the value for all sides */
export function sides(property: 'padding' | 'margin', props: Props, fallback: unknown): Record<string, string | undefined> {
  const all = props[property] ?? fallback;
  return Object.fromEntries(
    ['Top', 'Right', 'Bottom', 'Left'].map((side) => [
      `${property}-${side.toLowerCase()}`,
      length(props[`${property}${side}`] ?? all),
    ]),
  );
}

export const JUSTIFY: Record<string, string> = {
  start: 'flex-start', center: 'center', end: 'flex-end',
  between: 'space-between', around: 'space-around', evenly: 'space-evenly',
};
export const ALIGN: Record<string, string> = {
  auto: 'auto', start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch', baseline: 'baseline',
};
export const FONT_WEIGHTS: Record<string, string> = { normal: '400', medium: '500', semibold: '600', bold: '700' };

export function pick(map: Record<string, string>, key: unknown, fallback: string): string {
  return Object.hasOwn(map, String(key)) ? map[String(key)]! : (map[fallback] ?? fallback);
}

/** A stored text, or the block's default if there is none */
export function textProp(input: unknown, fallback: string): string {
  return typeof input === 'string' || typeof input === 'number' ? String(input) : fallback;
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ─── Schema fields ─────────────────────────────────────────────────────
// Lenient on purpose: they only refuse what a block cannot use at all, so no page changes

/** Text or a number, such as "24px" or 24 */
export const scalar = z.union([z.string(), z.number()]).nullish();
/** A switch. Old content may hold "true" or 1 */
export const flag = z.union([z.boolean(), z.string(), z.number()]).nullish();

/** A schema with the same kind of field for every name */
export function fields<K extends string>(field: typeof scalar | typeof flag, ...names: K[]): Record<K, typeof field> {
  return Object.fromEntries(names.map((name) => [name, field])) as Record<K, typeof field>;
}

export const paddings = fields(scalar, 'padding', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft');
export const margins = fields(scalar, 'margin', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft');
