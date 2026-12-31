// PagePress v0.0.33 - 2026-12-30
// Dynamic data and visibility conditions: the fields, bindings and rules that the API and the admin share

import { SOCIAL_NETWORKS, type SocialNetwork } from './settings.js';

// ─── Dynamic Data ──────────────────────────────────────────────────────

/** Every field a binding can show. The server resolves them, for the public page and the builder alike */
export type DynamicDataField =
  | 'site.title'
  | 'site.description'
  | 'site.url'
  | 'site.logo'
  | `site.social.${SocialNetwork}`
  | 'page.title'
  | 'page.slug'
  | 'page.date'
  | 'page.author'
  | 'user.name'
  | 'user.email'
  | 'user.role'
  | 'member.name'
  | 'member.email'
  /** The title of an archive or category page */
  | 'archive.title'
  | 'search.query'
  /** The current entry of a loop or template: `item.title`, `item.price`, `item.author.name` */
  | `item.${string}`;

export const DYNAMIC_DATA_FIELDS: readonly DynamicDataField[] = [
  'site.title',
  'site.description',
  'site.url',
  'site.logo',
  ...SOCIAL_NETWORKS.map((network) => `site.social.${network}` as const),
  'page.title',
  'page.slug',
  'page.date',
  'page.author',
  'user.name',
  'user.email',
  'user.role',
  'member.name',
  'member.email',
  'archive.title',
  'search.query',
];

export const ITEM_FIELD = /^item(\.[a-z][a-z0-9_]{0,39}){1,2}$/;

export function isDynamicDataField(value: string): value is DynamicDataField {
  return (DYNAMIC_DATA_FIELDS as readonly string[]).includes(value) || ITEM_FIELD.test(value);
}

/** A dynamic data binding attached to a component prop. The prop name is the key of `DynamicBindings` */
export interface DynamicBinding {
  field: DynamicDataField;
  /** Shown when the field is empty or unavailable */
  fallback: string;
}

/** Map of prop names (`text`, `src`, `alt`, `href`) to their bindings */
export type DynamicBindings = Record<string, DynamicBinding>;

/** Categories of dynamic data sources, for the picker */
export type DynamicDataSourceCategory = 'site' | 'page' | 'user' | 'member' | 'item' | 'archive';

/** Dynamic data source descriptor (for the picker UI) */
export interface DynamicDataSource {
  field: DynamicDataField;
  label: string;
  category: DynamicDataSourceCategory;
  description: string;
  /** Expected value type, which affects how it is shown */
  valueType: 'text' | 'url' | 'date' | 'image';
}

// ─── Conditional Visibility ────────────────────────────────────────────

export const CONDITION_OPERATOR_KEYS = [
  'equals',
  'not_equals',
  'contains',
  'not_contains',
  'is_empty',
  'is_not_empty',
] as const;

export type ConditionOperator = typeof CONDITION_OPERATOR_KEYS[number];

/** The things a condition can test. The ones that are yes/no ignore the operator and the value */
export const CONDITION_SUBJECT_KEYS = [
  'user.logged_in',
  'user.logged_out',
  'user.role',
  'member.logged_in',
  'member.logged_out',
  'member.group',
  'page.is_homepage',
  'device.mobile',
  'device.tablet',
  'device.desktop',
] as const;

export type ConditionSubject = typeof CONDITION_SUBJECT_KEYS[number];

/** A single visibility condition. Stored values are not trusted: the subject is a plain string */
export interface VisibilityCondition {
  id: string;
  subject: string;
  operator: ConditionOperator;
  value: string;
}

export interface ConditionGroup {
  id: string;
  logic: 'and' | 'or';
  conditions: VisibilityCondition[];
}

export interface VisibilityRules {
  enabled: boolean;
  /** 'and' = every group must pass, 'or' = one group is enough */
  groupLogic: 'and' | 'or';
  groups: ConditionGroup[];
}

/** The three devices the conditions know. Mobile covers mobile portrait too */
export type Device = 'desktop' | 'tablet' | 'mobile';

export const DEVICES: readonly Device[] = ['desktop', 'tablet', 'mobile'];

/** What a rule is evaluated against, apart from the device */
export interface VisibilityContext {
  loggedIn: boolean;
  /** The role of the logged-in user, or 'visitor' */
  role: string;
  isHomepage: boolean;
  /** The groups of the logged-in member (their names), null or left out for none */
  memberGroups?: readonly string[] | null;
}

const BOOLEAN_SUBJECTS = new Set<string>([
  'user.logged_in',
  'user.logged_out',
  'member.logged_in',
  'member.logged_out',
  'page.is_homepage',
  'device.mobile',
  'device.tablet',
  'device.desktop',
]);

/** Whether a rule uses something of the visitor (`user.*`), so that its page must not be cached */
export function rulesUsePersonalData(rules: VisibilityRules | undefined): boolean {
  return (rules?.groups ?? []).some((group) =>
    group.conditions.some((condition) => condition.subject.startsWith('user.') || condition.subject.startsWith('member.')),
  );
}

/** Names of subjects and operators that this version does not know. Such a rule always hides its element */
export function unknownRuleParts(rules: VisibilityRules | undefined): string[] {
  const known = new Set<string>([...CONDITION_SUBJECT_KEYS, ...CONDITION_OPERATOR_KEYS]);
  const unknown: string[] = [];
  for (const group of rules?.groups ?? []) {
    for (const condition of group.conditions) {
      if (!known.has(condition.subject)) unknown.push(condition.subject);
      if (!BOOLEAN_SUBJECTS.has(condition.subject) && !known.has(condition.operator)) unknown.push(condition.operator);
    }
  }
  return unknown;
}

/** true or false, or null when the condition cannot be evaluated */
function conditionHolds(condition: VisibilityCondition, ctx: VisibilityContext, device: Device): boolean | null {
  switch (condition.subject) {
    case 'user.logged_in':
      return ctx.loggedIn;
    case 'user.logged_out':
      return !ctx.loggedIn;
    case 'member.logged_in':
      return !!ctx.memberGroups;
    case 'member.logged_out':
      return !ctx.memberGroups;
    case 'member.group': {
      // Whether one of the groups passes. Negated operators mean that none does
      const groups = ctx.memberGroups ?? [];
      const wanted = condition.value;
      switch (condition.operator) {
        case 'equals': return groups.includes(wanted);
        case 'not_equals': return !groups.includes(wanted);
        case 'contains': return groups.some((group) => group.includes(wanted));
        case 'not_contains': return !groups.some((group) => group.includes(wanted));
        case 'is_empty': return groups.length === 0;
        case 'is_not_empty': return groups.length > 0;
        default: return null;
      }
    }
    case 'page.is_homepage':
      return ctx.isHomepage;
    case 'device.mobile':
      return device === 'mobile';
    case 'device.tablet':
      return device === 'tablet';
    case 'device.desktop':
      return device === 'desktop';
    case 'user.role':
      break;
    default:
      return null;
  }

  const actual = ctx.role;
  const expected = condition.value;
  switch (condition.operator) {
    case 'equals':
      return actual === expected;
    case 'not_equals':
      return actual !== expected;
    case 'contains':
      return actual.includes(expected);
    case 'not_contains':
      return !actual.includes(expected);
    case 'is_empty':
      return actual === '';
    case 'is_not_empty':
      return actual !== '';
    default:
      return null;
  }
}

function groupHolds(group: ConditionGroup, ctx: VisibilityContext, device: Device): boolean | null {
  if (group.conditions.length === 0) return true;
  const results = group.conditions.map((condition) => conditionHolds(condition, ctx, device));
  if (results.includes(null)) return null;
  const holds = results as boolean[];
  return group.logic === 'and' ? holds.every(Boolean) : holds.some(Boolean);
}

/**
 * Whether an element with these rules is shown in this context on this device.
 * Without rules it is always shown. A rule that cannot be evaluated hides the element.
 */
export function isVisible(rules: VisibilityRules | undefined, ctx: VisibilityContext, device: Device): boolean {
  if (!rules || !rules.enabled || rules.groups.length === 0) return true;

  const results = rules.groups.map((group) => groupHolds(group, ctx, device));
  if (results.includes(null)) return false;
  const holds = results as boolean[];
  return rules.groupLogic === 'and' ? holds.every(Boolean) : holds.some(Boolean);
}

/** The devices on which the element stays hidden. Empty when it is shown on every device */
export function hiddenDevices(rules: VisibilityRules | undefined, ctx: VisibilityContext): Device[] {
  return DEVICES.filter((device) => !isVisible(rules, ctx, device));
}

/**
 * The devices on which an element is hidden: those of its conditions, and those switched off in
 * its "Visible on" setting (`metadata.hiddenOn`). Unknown values in the setting are ignored
 */
export function hiddenDevicesWithSetting(
  rules: VisibilityRules | undefined,
  ctx: VisibilityContext,
  hiddenOn: unknown,
): Device[] {
  const fromSetting: unknown[] = Array.isArray(hiddenOn) ? hiddenOn : [];
  const fromRules = hiddenDevices(rules, ctx);
  return DEVICES.filter((device) => fromRules.includes(device) || fromSetting.includes(device));
}
