// PagePress v0.0.34 - 2026-12-30
// Layered styling. An element or a class has a base, each narrower screen can change some of its
// values, and each state can change some too. A narrower screen stores only the values that differ
// from the level above, so a later change on a larger screen still reaches it, value by value.
// The builder and the public renderer both read the layers from here.

import type { AdvancedStyling, BreakpointStyling, PseudoStateStyling } from './styles.js';

/** The narrower breakpoints, from the widest to the narrowest. Desktop is the base */
export const NARROW_BREAKPOINTS = ['tablet', 'mobile', 'mobilePortrait'] as const;
export type NarrowBreakpoint = (typeof NARROW_BREAKPOINTS)[number];
export type BreakpointName = 'desktop' | NarrowBreakpoint;

/** What an element or a class stores for its look. The same names as the props of an element */
export interface StyleBag {
  advancedStyling?: Partial<AdvancedStyling>;
  pseudoStateStyling?: PseudoStateStyling;
  breakpointStyling?: BreakpointStyling;
}

type Plain = Record<string, unknown>;

function isPlain(value: unknown): value is Plain {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * `top` on top of `base`. Objects are merged key by key, so a value set on a narrower screen
 * replaces only its own key. Anything else in `top` replaces the value of `base`
 */
export function mergeDeep(base: unknown, top: unknown): unknown {
  if (top === undefined) return base;
  if (!isPlain(base) || !isPlain(top)) return top;
  const merged: Plain = { ...base };
  for (const [key, value] of Object.entries(top)) merged[key] = mergeDeep(base[key], value);
  return merged;
}

/**
 * The part of `value` that differs from `inherited`. Nothing is returned for a value that equals
 * what would be shown anyway, so a narrower screen does not store it
 */
export function changedFrom(value: unknown, inherited: unknown): unknown {
  if (isPlain(value)) {
    const changed: Plain = {};
    for (const [key, item] of Object.entries(value)) {
      const part = changedFrom(item, isPlain(inherited) ? inherited[key] : undefined);
      if (part !== undefined) changed[key] = part;
    }
    return Object.keys(changed).length > 0 ? changed : undefined;
  }
  return JSON.stringify(value) === JSON.stringify(inherited) ? undefined : value;
}

/** The object without empty objects: an empty group is removed rather than stored */
function setOrDrop(object: Plain, key: string, value: unknown): Plain {
  const copy: Plain = { ...object };
  if (value === undefined || (isPlain(value) && Object.keys(value).length === 0)) delete copy[key];
  else copy[key] = value;
  return copy;
}

/** The bag with these narrower screens. The key is left out when there are none */
function withBreakpoints(bag: StyleBag, breakpoints: Plain): StyleBag {
  const { breakpointStyling: _previous, ...rest } = bag;
  return Object.keys(breakpoints).length > 0 ? { ...rest, breakpointStyling: breakpoints as BreakpointStyling } : rest;
}

/** The object without the value at `path`, and without the parents that become empty */
function removePath(value: Plain, path: readonly string[]): Plain {
  const [head, ...rest] = path;
  if (head === undefined) return value;
  const copy: Plain = { ...value };
  if (rest.length === 0) {
    delete copy[head];
  } else if (isPlain(copy[head])) {
    copy[head] = removePath(copy[head], rest);
    if (Object.keys(copy[head] as Plain).length === 0) delete copy[head];
  }
  return copy;
}

function indexOf(breakpoint: BreakpointName): number {
  return breakpoint === 'desktop' ? -1 : NARROW_BREAKPOINTS.indexOf(breakpoint);
}

/** The base with the narrower screens up to `last` merged on top, in order */
function baseThrough(bag: StyleBag, last: number): Partial<AdvancedStyling> {
  let merged: unknown = bag.advancedStyling ?? {};
  for (const name of NARROW_BREAKPOINTS.slice(0, last + 1)) {
    const { pseudoStates: _states, ...entry } = bag.breakpointStyling?.[name] ?? {};
    merged = mergeDeep(merged, entry);
  }
  return merged as Partial<AdvancedStyling>;
}

/**
 * What a screen and a state show in the editor and on the page: the base with the narrower screens
 * up to it, and the state of the screen on top
 */
export function viewAt(bag: StyleBag, breakpoint: BreakpointName, pseudoState = 'default'): Partial<AdvancedStyling> {
  const index = indexOf(breakpoint);
  if (index < 0) {
    if (pseudoState === 'default') return bag.advancedStyling ?? {};
    const state = (bag.pseudoStateStyling as Record<string, Partial<AdvancedStyling> | undefined> | undefined)?.[pseudoState];
    return mergeDeep(bag.advancedStyling ?? {}, state) as Partial<AdvancedStyling>;
  }
  if (pseudoState === 'default') return baseThrough(bag, index);
  const name = NARROW_BREAKPOINTS[index]!;
  const states = bag.breakpointStyling?.[name]?.pseudoStates as Record<string, Partial<AdvancedStyling> | undefined> | undefined;
  return mergeDeep(baseThrough(bag, index), states?.[pseudoState]) as Partial<AdvancedStyling>;
}

/**
 * The base and the states that a narrower screen applies on the page: those of every screen up to
 * it. The desktop states are not in it, they apply on every screen already
 */
export function narrowLevel(bag: StyleBag, breakpoint: NarrowBreakpoint): {
  base: Partial<AdvancedStyling>;
  states: PseudoStateStyling;
} {
  const last = NARROW_BREAKPOINTS.indexOf(breakpoint);
  const states: Plain = {};
  for (const name of NARROW_BREAKPOINTS.slice(0, last + 1)) {
    const own = bag.breakpointStyling?.[name]?.pseudoStates ?? {};
    for (const [state, styling] of Object.entries(own)) states[state] = mergeDeep(states[state], styling);
  }
  return { base: baseThrough(bag, last), states: states as PseudoStateStyling };
}

/** A change of one category of what the editor shows */
export interface StyleEdit {
  breakpoint: BreakpointName;
  pseudoState: string;
  category: keyof AdvancedStyling;
  /** The whole category as the editor now shows it, including the values it inherits */
  value: unknown;
}

/**
 * The bag after an edit. The base and the desktop states store the whole category. A narrower
 * screen (or a state of it) stores only the values that differ from what it shows without the edit
 */
export function editStyle(bag: StyleBag, edit: StyleEdit): StyleBag {
  const { breakpoint, pseudoState, category, value } = edit;
  const index = indexOf(breakpoint);

  if (index < 0) {
    if (pseudoState === 'default') return { ...bag, advancedStyling: { ...bag.advancedStyling, [category]: value } };
    const states = (bag.pseudoStateStyling ?? {}) as Plain;
    const state = { ...(states[pseudoState] as Plain | undefined), [category]: value };
    return { ...bag, pseudoStateStyling: { ...states, [pseudoState]: state } as PseudoStateStyling };
  }

  const name = NARROW_BREAKPOINTS[index]!;
  const entry = (bag.breakpointStyling?.[name] ?? {}) as Plain;
  const ownPseudo = (entry.pseudoStates ?? {}) as Plain;

  let next: Plain;
  if (pseudoState === 'default') {
    const changes = changedFrom(value, baseThrough(bag, index - 1)[category]);
    next = setOrDrop(entry, category, changes);
  } else {
    const changes = changedFrom(value, baseThrough(bag, index)[category]);
    const state = setOrDrop((ownPseudo[pseudoState] ?? {}) as Plain, category, changes);
    next = setOrDrop(entry, 'pseudoStates', setOrDrop(ownPseudo, pseudoState, state));
  }

  return withBreakpoints(bag, setOrDrop((bag.breakpointStyling ?? {}) as Plain, name, next));
}

/**
 * The bag without one value that a narrower screen (or its state) sets itself. The value falls
 * back to the larger screen again. `path` starts with the category, such as ["layout", "padding", "top"]
 */
export function resetStyle(bag: StyleBag, breakpoint: BreakpointName, pseudoState: string, path: readonly string[]): StyleBag {
  const index = indexOf(breakpoint);
  if (index < 0) return bag;
  const name = NARROW_BREAKPOINTS[index]!;
  const entry = (bag.breakpointStyling?.[name] ?? {}) as Plain;
  const next = pseudoState === 'default'
    ? removePath(entry, path)
    : removePath(entry, ['pseudoStates', pseudoState, ...path]);
  return withBreakpoints(bag, setOrDrop((bag.breakpointStyling ?? {}) as Plain, name, next));
}

/** The paths of every value of one category that a narrower screen (or its state) sets itself */
export function ownPaths(bag: StyleBag, breakpoint: BreakpointName, pseudoState: string, category: keyof AdvancedStyling): string[][] {
  const index = indexOf(breakpoint);
  if (index < 0) return [];
  const entry = (bag.breakpointStyling?.[NARROW_BREAKPOINTS[index]!] ?? {}) as Plain;
  const group = pseudoState === 'default'
    ? entry[category]
    : ((entry.pseudoStates as Plain | undefined)?.[pseudoState] as Plain | undefined)?.[category];

  const leaves = (value: unknown, prefix: string[]): string[][] =>
    isPlain(value) ? Object.entries(value).flatMap(([key, item]) => leaves(item, [...prefix, key])) : [prefix];
  return group === undefined ? [] : leaves(group, [category]);
}

/** Whether a narrower screen (or its state) sets this value itself. Desktop has nothing above it */
export function overridesLarger(bag: StyleBag, breakpoint: BreakpointName, pseudoState: string, path: readonly string[]): boolean {
  const index = indexOf(breakpoint);
  if (index < 0) return false;
  const entry = (bag.breakpointStyling?.[NARROW_BREAKPOINTS[index]!] ?? {}) as Plain;
  let value: unknown = pseudoState === 'default' ? entry : (entry.pseudoStates as Plain | undefined)?.[pseudoState];
  for (const key of path) value = isPlain(value) ? value[key] : undefined;
  return value !== undefined;
}

/**
 * The bag without one value of the layer that is edited, also on desktop. On a narrower screen it
 * falls back to the larger screen, on desktop to the classes and the theme
 */
export function clearStyle(bag: StyleBag, breakpoint: BreakpointName, pseudoState: string, path: readonly string[]): StyleBag {
  if (breakpoint !== 'desktop') return resetStyle(bag, breakpoint, pseudoState, path);
  if (pseudoState === 'default') {
    return { ...bag, advancedStyling: removePath((bag.advancedStyling ?? {}) as Plain, path) as Partial<AdvancedStyling> };
  }
  const states = removePath((bag.pseudoStateStyling ?? {}) as Plain, [pseudoState, ...path]);
  return { ...bag, pseudoStateStyling: states as PseudoStateStyling };
}
