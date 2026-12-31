// Content types and custom fields. The API checks values with these schemas and the admin builds its forms from them

import { z } from 'zod';
import { dataAccessSchema } from './members.js';

export const FIELD_TYPES = [
  'text', 'longtext', 'richtext', 'number', 'switch', 'date', 'select', 'colour', 'link',
  'image', 'gallery', 'file', 'relation', 'repeater', 'group',
] as const;
export type FieldType = typeof FIELD_TYPES[number];

/** Field types that hold other fields */
export const CONTAINER_TYPES: readonly FieldType[] = ['repeater', 'group'];

export const FIELD_KEY = /^[a-z][a-z0-9_]{0,39}$/;
export const TYPE_SLUG = /^[a-z][a-z0-9-]{0,39}$/;
/** The permissions of a content type, such as `content.project.read` */
export const CONTENT_ACTIONS = ['read', 'create', 'update', 'delete', 'publish'] as const;
export type ContentAction = typeof CONTENT_ACTIONS[number];
export const contentPermission = (type: string, action: ContentAction) => `content.${type}.${action}`;
export const CONTENT_PERMISSION = /^content\.[a-z][a-z0-9-]*\.(read|create|update|delete|publish)$/;

export interface FieldRules {
  /** Shortest text, smallest number or fewest items */
  min?: number;
  max?: number;
  /** Whole numbers only */
  integer?: boolean;
}

export interface SelectOption {
  value: string;
  label: string;
}

export interface FieldDefinition {
  /** Stays when the key changes, so that the data can follow */
  id: string;
  key: string;
  type: FieldType;
  label: string;
  help?: string;
  required?: boolean;
  default?: unknown;
  rules?: FieldRules;
  /** select */
  options?: SelectOption[];
  /** select and relation */
  multiple?: boolean;
  /** The same in every language, such as a price: publishing one language updates the others */
  shared?: boolean;
  /** relation: the slug of the type that can be chosen */
  target?: string;
  /** repeater and group */
  fields?: FieldDefinition[];
  /** Belongs to a plugin: cannot be removed or changed in its key or type */
  locked?: boolean;
}

const optionSchema = z.strictObject({ value: z.string().min(1).max(100), label: z.string().min(1).max(100) });
const rulesSchema = z.strictObject({
  min: z.number().finite().optional(),
  max: z.number().finite().optional(),
  integer: z.boolean().optional(),
});

export const fieldDefinitionSchema: z.ZodType<FieldDefinition> = z.lazy(() => z.strictObject({
  id: z.string().min(1).max(60),
  key: z.string().regex(FIELD_KEY, 'Use lower case letters, numbers and _ , starting with a letter'),
  type: z.enum(FIELD_TYPES),
  label: z.string().min(1).max(100),
  help: z.string().max(500).optional(),
  required: z.boolean().optional(),
  default: z.unknown().optional(),
  rules: rulesSchema.optional(),
  options: z.array(optionSchema).max(200).optional(),
  multiple: z.boolean().optional(),
  shared: z.boolean().optional(),
  target: z.string().regex(TYPE_SLUG).optional(),
  fields: z.array(fieldDefinitionSchema).max(50).optional(),
  locked: z.boolean().optional(),
}));

/** Problems that the shape alone does not show: double keys, a select without options, containers in containers */
export function checkFields(fields: FieldDefinition[], nested = false): string[] {
  const problems: string[] = [];
  const keys = new Set<string>();
  const ids = new Set<string>();
  for (const field of fields) {
    if (keys.has(field.key)) problems.push(`The key "${field.key}" is used twice`);
    if (ids.has(field.id)) problems.push(`The field ID "${field.id}" is used twice`);
    keys.add(field.key);
    ids.add(field.id);
    if (field.type === 'select' && !field.options?.length) problems.push(`"${field.label}" needs at least one option`);
    if (field.type === 'relation' && !field.target) problems.push(`"${field.label}" needs the type it refers to`);
    if (CONTAINER_TYPES.includes(field.type)) {
      if (nested) problems.push(`"${field.label}": groups and repeaters cannot be inside one another`);
      else if (!field.fields?.length) problems.push(`"${field.label}" needs at least one field`);
      else problems.push(...checkFields(field.fields, true));
    }
    // A relation inside a repeater or group would not be tracked
    if (nested && field.type === 'relation') problems.push(`"${field.label}": relations cannot be inside a group or repeater`);
  }
  return problems;
}

export const fieldsSchema = z.array(fieldDefinitionSchema).max(100).superRefine((fields, ctx) => {
  for (const message of checkFields(fields)) ctx.addIssue({ code: 'custom', message });
});

// ─── Values ────────────────────────────────────────────────────────────

/** Links are relative, or use http, https, mailto or tel. Anything else, such as javascript:, is refused */
export function isSafeLink(url: string): boolean {
  const compact = url.replace(/[\u0000- ]/g, '');
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(compact)?.[1]?.toLowerCase();
  return !scheme || ['http', 'https', 'mailto', 'tel'].includes(scheme);
}

const address = z.string().max(2000).refine(isSafeLink, 'This kind of address is not allowed');

export interface LinkValue {
  url: string;
  label?: string;
  newTab?: boolean;
}

const linkSchema = z.strictObject({ url: address, label: z.string().max(200).optional(), newTab: z.boolean().optional() });

const isDate = (value: string) => {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
};

/** An empty value: not filled in */
export function isEmptyValue(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return true;
  if (Array.isArray(value)) return value.length === 0;
  return typeof value === 'object' && 'url' in value && (value as LinkValue).url === '';
}

function ranged(schema: z.ZodString, rules: FieldRules | undefined): z.ZodString {
  let next = schema;
  if (rules?.min !== undefined) next = next.min(rules.min);
  if (rules?.max !== undefined) next = next.max(rules.max);
  return next;
}

function counted<T extends z.ZodType>(item: T, rules: FieldRules | undefined) {
  let next = z.array(item).max(rules?.max ?? 500);
  if (rules?.min !== undefined) next = next.min(rules.min);
  return next;
}

/** The schema of a value that is filled in */
function valueSchema(field: FieldDefinition, draft = false): z.ZodType {
  const { rules } = field;
  switch (field.type) {
    case 'text': return ranged(z.string().max(1000), rules);
    case 'longtext': return ranged(z.string().max(100_000), rules);
    case 'richtext': return ranged(z.string().max(500_000), rules);
    case 'number': {
      let schema = z.number().finite();
      if (rules?.integer) schema = schema.int();
      if (rules?.min !== undefined) schema = schema.min(rules.min);
      if (rules?.max !== undefined) schema = schema.max(rules.max);
      return schema;
    }
    case 'switch': return z.boolean();
    case 'date': return z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date such as 2027-03-28').refine(isDate, 'This date does not exist');
    case 'select': {
      const values = (field.options ?? []).map((option) => option.value);
      const one = z.string().refine((value) => values.includes(value), 'Choose one of the options');
      return field.multiple ? counted(one, rules) : one;
    }
    case 'colour': return z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/, 'Use a colour such as #336699');
    case 'link': return linkSchema;
    case 'image':
    case 'file': return address;
    case 'gallery': return counted(address, rules);
    case 'relation': {
      const ids = counted(z.string().min(1).max(100), rules);
      return field.multiple ? ids : ids.max(1);
    }
    // Inside, keys of deleted fields are kept, so that their data stays until the type is cleaned
    case 'group': return buildEntrySchema(field.fields ?? [], { draft, loose: true });
    case 'repeater': return counted(buildEntrySchema(field.fields ?? [], { draft, loose: true }), rules);
  }
}

/**
 * The schema of the values of a set of fields, for the API and the forms. Empty values are allowed
 * for fields that are not required. `draft` allows required fields to be empty, so that work can be saved.
 * Keys that no field has are dropped at the top level: the server keeps the stored ones itself
 */
export function buildEntrySchema(fields: FieldDefinition[], options: { draft?: boolean; loose?: boolean } = {}): z.ZodType<Record<string, unknown>> {
  const schemas = fields.map((field) => [field, valueSchema(field, options.draft)] as const);
  return z.record(z.string(), z.unknown()).transform((input, ctx) => {
    const result: Record<string, unknown> = options.loose ? { ...input } : {};
    for (const [field, schema] of schemas) {
      const value = input[field.key];
      delete result[field.key];
      if (isEmptyValue(value)) {
        if (field.required && !options.draft && field.type !== 'switch') {
          ctx.addIssue({ code: 'custom', message: `${field.label} is required`, path: [field.key] });
        }
        continue;
      }
      const parsed = schema.safeParse(value);
      if (parsed.success) result[field.key] = parsed.data;
      else for (const issue of parsed.error.issues) ctx.addIssue({ code: 'custom', message: issue.message, path: [field.key, ...issue.path] });
    }
    return result;
  });
}

/** The values a new entry starts with */
export function defaultValues(fields: FieldDefinition[]): Record<string, unknown> {
  return Object.fromEntries(fields.flatMap((field) => {
    if (field.default !== undefined) return [[field.key, field.default]];
    if (field.type === 'group') return [[field.key, defaultValues(field.fields ?? [])]];
    return [];
  }));
}

// ─── Changing the type of a field ──────────────────────────────────────

/** The text of a value, as conversions read it */
function asText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value) && value.length === 1) return asText(value[0]);
  if (value && typeof value === 'object' && 'url' in value) return String((value as LinkValue).url);
  return '';
}

const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * A value in the new type of a field. Returns `ok: false` when it cannot be converted.
 * Empty values are always fine
 */
export function convertValue(value: unknown, from: FieldDefinition, to: FieldDefinition): { ok: boolean; value?: unknown } {
  if (isEmptyValue(value)) return { ok: true };
  if (from.type === to.type && from.type !== 'select' && from.type !== 'relation') return check(value, to);
  // Containers and relations hold things that no other type can
  if ([from.type, to.type].some((type) => CONTAINER_TYPES.includes(type) || type === 'relation')) {
    return from.type === to.type ? check(value, to) : { ok: false };
  }
  const text = asText(value);
  switch (to.type) {
    case 'richtext': return text ? check(`<p>${escapeHtml(text).replace(/\n/g, '<br>')}</p>`, to) : { ok: false };
    case 'number': {
      const number = Number(text.trim().replace(',', '.'));
      return text.trim() && Number.isFinite(number) ? check(number, to) : { ok: false };
    }
    case 'switch': {
      const lower = text.trim().toLowerCase();
      if (['true', '1', 'yes', 'on'].includes(lower)) return { ok: true, value: true };
      return ['false', '0', 'no', 'off'].includes(lower) ? { ok: true, value: false } : { ok: false };
    }
    case 'link': return text ? check({ url: text }, to) : { ok: false };
    case 'gallery': return check(Array.isArray(value) ? value : [text], to);
    case 'select': {
      const list = Array.isArray(value) ? value.map(asText) : [text];
      if (!to.multiple && list.length > 1) return { ok: false };
      return check(to.multiple ? list : list[0], to);
    }
    default: return text ? check(text, to) : { ok: false };
  }
}

function check(value: unknown, field: FieldDefinition): { ok: boolean; value?: unknown } {
  const result = valueSchema(field).safeParse(value);
  return result.success ? { ok: true, value: result.data } : { ok: false };
}

// ─── Content types ─────────────────────────────────────────────────────

export const contentTypeSettingsSchema = z.strictObject({
  /** Entries have a public address */
  public: z.boolean().default(true),
  /** The first part of the address, such as `/projects`. Posts use the blog path of the site */
  basePath: z.string().max(200).regex(/^\/[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/).optional(),
  /** The body is edited in the builder */
  builder: z.boolean().default(false),
  sortBy: z.string().max(60).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
  taxonomies: z.array(z.string().max(60)).max(20).default([]),
  /** What visitors and members may do with the entries, see members.ts */
  access: dataAccessSchema.optional(),
});
export type ContentTypeSettings = z.infer<typeof contentTypeSettingsSchema>;

export interface ContentType {
  id: string;
  slug: string;
  name: string;
  /** Name of an icon of Lucide */
  icon: string;
  fields: FieldDefinition[];
  settings: ContentTypeSettings;
  /** `user`, `core` or the ID of a plugin */
  source: string;
}

/** What is needed to make a type, and what an export holds */
export const contentTypeInputSchema = z.strictObject({
  slug: z.string().regex(TYPE_SLUG, 'Use lower case letters, numbers and - , starting with a letter'),
  name: z.string().min(1).max(100),
  icon: z.string().max(60).default('file-text'),
  fields: fieldsSchema.default([]),
  settings: contentTypeSettingsSchema.prefault({}),
});
export type ContentTypeInput = z.input<typeof contentTypeInputSchema>;

export interface Term {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  /** Empty for the main language of the site */
  locale?: string;
}

export interface Taxonomy {
  id: string;
  slug: string;
  name: string;
  terms: Term[];
}
