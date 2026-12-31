// PagePress v0.0.34 - 2026-12-30
// Reusable classes: their shape, their names, the CSS they become, and how an element's applied
// classes (stored as IDs) turn into the names of the HTML class attribute

import { z } from 'zod';
import type { StyleBag } from './cascade.js';
import type { BreakpointWidths } from './theme.js';
import { composeElementCss } from './element-css.js';

export const STYLE_CLASS_CATEGORIES = ['layout', 'typography', 'background', 'border', 'effects', 'custom'] as const;
export type StyleClassCategory = (typeof STYLE_CLASS_CATEGORIES)[number];

/** A class as the API and the builder have it */
export interface StyleClass {
  id: string;
  /** The CSS class name, as written in the HTML. Unique */
  name: string;
  label: string;
  category: StyleClassCategory;
  styling: StyleBag;
  createdAt: string;
  updatedAt: string;
}

/** Where a class is applied: on pages, and in global elements. Drafts are counted too */
export interface StyleClassUsage {
  pages: Array<{ id: string; title: string; count: number }>;
  globalElements: Array<{ id: string; name: string; count: number }>;
  total: number;
}

/** Letters, digits, `-` and `_`, starting with a letter, at most 64 characters */
export const CLASS_NAME_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/;

/** Turns any text into a class name that CLASS_NAME_PATTERN accepts. Empty if nothing is left */
export function sanitizeClassName(text: string): string {
  const name = text
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
    .replace(/-+$/g, '');
  return name && !/^[a-z]/.test(name) ? `c-${name}`.slice(0, 64) : name;
}

const UNSAFE_STYLE_TEXT = /[{}<>;\\]|url\s*\(|@import|\/\*|\*\//i;
const MAX_STYLE_TEXT = 500;
const MAX_STYLE_DEPTH = 12;

/**
 * Checks what a class may store: only plain JSON, and no text that could leave its declaration.
 * Returns the problem, or null when the value is fine
 */
export function styleProblem(value: unknown, depth = 0): string | null {
  if (depth > MAX_STYLE_DEPTH) return 'The styling is nested too deeply';
  if (value === null || typeof value === 'boolean') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? null : 'A number is not finite';
  if (typeof value === 'string') {
    if (value.length > MAX_STYLE_TEXT) return 'A value is too long';
    return UNSAFE_STYLE_TEXT.test(value) ? `The value "${value.slice(0, 40)}" is not allowed in a style` : null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const problem = styleProblem(item, depth + 1);
      if (problem) return problem;
    }
    return null;
  }
  if (typeof value === 'object') {
    for (const item of Object.values(value)) {
      const problem = styleProblem(item, depth + 1);
      if (problem) return problem;
    }
    return null;
  }
  return 'A value is not allowed in a style';
}

/** The stored styling of a class. Only the three layers are kept; checked by styleProblem */
export const styleBagSchema = z
  .strictObject({
    advancedStyling: z.record(z.string(), z.unknown()).optional(),
    pseudoStateStyling: z.record(z.string(), z.unknown()).optional(),
    breakpointStyling: z.record(z.string(), z.unknown()).optional(),
  })
  .superRefine((bag, context) => {
    const problem = styleProblem(bag);
    if (problem) context.addIssue({ code: 'custom', message: problem });
    for (const key of Object.keys(bag.breakpointStyling ?? {})) {
      if (!['tablet', 'mobile', 'mobilePortrait'].includes(key)) {
        context.addIssue({ code: 'custom', message: `Unknown breakpoint "${key}"` });
      }
    }
  });

/** The CSS of one class: its base, its states and its narrower screens, as the public site writes them */
export function styleClassCss(
  cls: Pick<StyleClass, 'name' | 'styling'>,
  widths: BreakpointWidths,
  options: { simulate?: boolean } = {},
): string {
  return composeElementCss(`.${cls.name}`, { root: {} }, '', { ...cls.styling }, { breakpoints: widths, simulate: options.simulate });
}

type Props = Record<string, unknown>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * An element's applied classes, stored as IDs, turned into class names for the HTML.
 * A name from before the classes were stored is kept as it is, without CSS. An ID whose class was
 * deleted is dropped, and the element stays as it is in the content
 */
export function resolveClassRefs(
  props: Props,
  classes: readonly StyleClass[],
): { props: Props; used: StyleClass[] } {
  const metadata = props.metadata as { appliedClasses?: unknown } | undefined;
  if (!Array.isArray(metadata?.appliedClasses)) return { props, used: [] };

  const byId = new Map(classes.map((cls) => [cls.id, cls]));
  const byName = new Map(classes.map((cls) => [cls.name, cls]));
  const names: string[] = [];
  const used: StyleClass[] = [];

  for (const ref of metadata.appliedClasses) {
    if (typeof ref !== 'string') continue;
    const cls = byId.get(ref) ?? byName.get(ref);
    if (cls) {
      names.push(cls.name);
      if (!used.includes(cls)) used.push(cls);
    } else if (!UUID.test(ref)) {
      names.push(ref);
    }
  }

  return {
    props: {
      ...props,
      metadata: { ...(props.metadata as Props), appliedClasses: [...new Set(names)] },
    },
    used,
  };
}

/**
 * The classes in the order their CSS is written. Within one element, a class that comes later in
 * its list must come later in the CSS, so that it wins. Between elements the order of first use is kept.
 * If the elements disagree (a cycle), the order of first use is used for the rest
 */
export function orderClassesForCss(uses: ReadonlyArray<readonly StyleClass[]>): StyleClass[] {
  const nodes: StyleClass[] = [];
  const after = new Map<string, Set<string>>();
  const waiting = new Map<string, number>();

  for (const list of uses) {
    list.forEach((cls, index) => {
      if (!waiting.has(cls.id)) {
        nodes.push(cls);
        waiting.set(cls.id, 0);
      }
      if (index === 0) return;
      const before = list[index - 1]!.id;
      const followers = after.get(before) ?? new Set<string>();
      if (!followers.has(cls.id)) {
        followers.add(cls.id);
        after.set(before, followers);
        waiting.set(cls.id, (waiting.get(cls.id) ?? 0) + 1);
      }
    });
  }

  const ordered: StyleClass[] = [];
  const done = new Set<string>();
  while (ordered.length < nodes.length) {
    const ready = nodes.find((cls) => !done.has(cls.id) && (waiting.get(cls.id) ?? 0) <= 0);
    const next = ready ?? nodes.find((cls) => !done.has(cls.id))!;
    ordered.push(next);
    done.add(next.id);
    for (const id of after.get(next.id) ?? []) waiting.set(id, (waiting.get(id) ?? 0) - 1);
  }
  return ordered;
}

/** The CSS of the given classes, in the order of orderClassesForCss. `simulate` is for the builder's canvas */
export function classesCss(
  uses: ReadonlyArray<readonly StyleClass[]>,
  widths: BreakpointWidths,
  options: { simulate?: boolean } = {},
): string {
  return orderClassesForCss(uses)
    .map((cls) => styleClassCss(cls, widths, options))
    .filter(Boolean)
    .join('\n\n');
}

/** Whether a stored applied class is an ID, as opposed to a name from before the classes were stored */
export function isClassId(ref: string): boolean {
  return UUID.test(ref);
}
