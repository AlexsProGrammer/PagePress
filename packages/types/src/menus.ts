// Navigation menus: what is stored, what the API accepts and what a page shows of them

import { z } from 'zod';
import type { Device, VisibilityRules } from './dynamic-data.js';

export const MENU_ITEM_TYPES = ['page', 'entry', 'url', 'heading'] as const;
export type MenuItemType = typeof MENU_ITEM_TYPES[number];

export const MENU_DEPTH = 3;
export const MENU_ITEMS_MAX = 200;

/** Own addresses, anchors, web, mail and phone links. Spaces and control characters are refused */
export function isMenuUrl(url: string): boolean {
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0020\u007f-\u009f<>"\\]/.test(url)) return false;
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(url)?.[1]?.toLowerCase();
  return scheme ? ['http', 'https', 'mailto', 'tel'].includes(scheme) : /^[/#?]/.test(url);
}

const conditionSchema = z.strictObject({
  id: z.string().max(100),
  subject: z.string().max(60),
  operator: z.enum(['equals', 'not_equals', 'contains', 'not_contains', 'is_empty', 'is_not_empty']),
  value: z.string().max(200),
});

export const visibilityRulesSchema = z.strictObject({
  enabled: z.boolean(),
  groupLogic: z.enum(['and', 'or']),
  groups: z.array(z.strictObject({
    id: z.string().max(100),
    logic: z.enum(['and', 'or']),
    conditions: z.array(conditionSchema).max(10),
  })).max(10),
}) satisfies z.ZodType<VisibilityRules>;

/** An entry of a menu as the editor sends and gets it */
export interface MenuItemInput {
  /** Kept when it is an entry of this menu, otherwise the server gives a new one */
  id?: string;
  type: MenuItemType;
  /** Empty: the title of the page or entry it points to */
  label: string;
  /** The page or entry, for those types */
  targetId: string | null;
  url: string;
  newTab: boolean;
  cssClass: string;
  conditions: VisibilityRules | null;
  children: MenuItemInput[];
}

const shape = {
  id: z.string().max(100).optional(),
  type: z.enum(MENU_ITEM_TYPES),
  label: z.string().trim().max(200).default(''),
  targetId: z.string().max(100).nullable().default(null),
  url: z.string().max(2000).default(''),
  newTab: z.boolean().default(false),
  cssClass: z.string().max(200).regex(/^[A-Za-z0-9_ -]*$/, 'A class name has letters, digits, - and _').default(''),
  conditions: visibilityRulesSchema.nullable().default(null),
};

function checkItem(item: { type: MenuItemType; label: string; targetId: string | null; url: string }, context: z.RefinementCtx): void {
  const issue = (path: string, message: string) => context.addIssue({ code: 'custom', path: [path], message });
  if ((item.type === 'page' || item.type === 'entry') && !item.targetId) issue('targetId', 'Choose what the entry points to');
  if (item.type === 'url' && !isMenuUrl(item.url)) issue('url', 'Enter an address such as /contact or https://example.com');
  if ((item.type === 'url' || item.type === 'heading') && !item.label) issue('label', 'Enter a label');
}

// The levels are spelled out, so that a fourth one is refused
const level3 = z.strictObject({ ...shape, children: z.array(z.never()).max(0, `A menu has at most ${MENU_DEPTH} levels`).default([]) }).superRefine(checkItem);
const level2 = z.strictObject({ ...shape, children: z.array(level3).max(MENU_ITEMS_MAX).default([]) }).superRefine(checkItem);
const level1 = z.strictObject({ ...shape, children: z.array(level2).max(MENU_ITEMS_MAX).default([]) }).superRefine(checkItem);

const countItems = (items: ReadonlyArray<{ children: ReadonlyArray<unknown> }>): number =>
  items.reduce((sum, item) => sum + 1 + countItems(item.children as ReadonlyArray<{ children: unknown[] }>), 0);

export const menuNameSchema = z.string().trim().min(1).max(100);

/** A whole menu, saved in one request */
export const menuSaveSchema = z.strictObject({
  name: menuNameSchema,
  items: z.array(level1).max(MENU_ITEMS_MAX)
    .refine((items) => countItems(items) <= MENU_ITEMS_MAX, `A menu has at most ${MENU_ITEMS_MAX} entries`),
});
export type MenuSave = z.output<typeof menuSaveSchema>;

/** The state of what an entry points to */
export type MenuTargetStatus = 'live' | 'offline' | 'missing';

export interface MenuTarget {
  type: 'page' | 'entry';
  id: string;
  title: string;
  path: string;
  status: MenuTargetStatus;
}

export interface MenuSummary {
  id: string;
  name: string;
  /** Empty for the main language of the site */
  locale?: string;
}

export interface Menu extends MenuSummary {
  items: MenuItemInput[];
  /** What the entries point to, by ID */
  targets: Record<string, MenuTarget>;
}

/** An entry as a page shows it. Plugins may add their own through the `menu.items` filter */
export interface ResolvedMenuItem {
  id: string;
  label: string;
  /** Null for a heading */
  url: string | null;
  newTab?: boolean;
  cssClass?: string;
  /** This is the page that is shown */
  current?: boolean;
  /** A page below this entry, or an entry below it, is shown */
  currentParent?: boolean;
  /** Devices on which its conditions hide it */
  hiddenOn?: Device[];
  children?: ResolvedMenuItem[];
}

export interface Crumb {
  label: string;
  /** Null for a step without a page of its own */
  url: string | null;
}
