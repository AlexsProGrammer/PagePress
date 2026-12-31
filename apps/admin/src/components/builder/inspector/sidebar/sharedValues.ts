// Values of several elements at once: what they all share is shown, and only what is changed is
// written to each of them

import { editStyle, viewAt, type BreakpointName, type StyleBag } from '@pagepress/types';
import type { AdvancedStyling, PseudoClass } from '../styles/types';

type Plain = Record<string, unknown>;

function isPlain(value: unknown): value is Plain {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What all values have in common. Undefined if they differ */
export function common(values: unknown[]): unknown {
  const [first] = values;
  if (values.every((value) => same(value, first))) return first;
  if (!values.every(isPlain)) return undefined;
  const entries = Object.keys(first as Plain)
    .map((key) => [key, common(values.map((value) => (value as Plain)[key]))] as const)
    .filter(([, value]) => value !== undefined);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

/** `target` with every value that differs between `before` and `after` taken from `after` */
export function applyChanges(target: unknown, before: unknown, after: unknown): unknown {
  if (same(before, after)) return target;
  if (!isPlain(after)) return after;
  const result: Plain = { ...(isPlain(target) ? target : {}) };
  const old = isPlain(before) ? before : {};
  for (const key of new Set([...Object.keys(old), ...Object.keys(after)])) {
    if (same(old[key], after[key])) continue;
    if (after[key] === undefined) delete result[key];
    else result[key] = applyChanges(result[key], old[key], after[key]);
  }
  return result;
}

export interface SharedEdit {
  breakpoint: BreakpointName;
  pseudoState: PseudoClass;
  category: keyof AdvancedStyling;
  /** What the control showed, and what it says now */
  before: unknown;
  after: unknown;
}

/** The styling of one element after a change made for all of them */
export function editShared(bag: StyleBag, { breakpoint, pseudoState, category, before, after }: SharedEdit): StyleBag {
  const current = (viewAt(bag, breakpoint, pseudoState) as AdvancedStyling)[category];
  return editStyle(bag, {
    breakpoint,
    pseudoState,
    category,
    value: applyChanges(current, before, after) as AdvancedStyling[typeof category],
  });
}
