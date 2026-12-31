// The settings of a query loop. The block stores them, the server runs them

import { z } from 'zod';
import { FIELD_KEY, TYPE_SLUG } from './content.js';

export const QUERY_OPERATORS = ['eq', 'ne', 'gte', 'lte', 'contains'] as const;
export type QueryOperator = typeof QUERY_OPERATORS[number];
export const QUERY_PAGINATION = ['none', 'numbers', 'more'] as const;
export const MAX_LOOP_DEPTH = 3;
export const MAX_LOOP_ITEMS = 100;

export const queryFilterSchema = z.object({
  field: z.string().regex(FIELD_KEY),
  op: z.enum(QUERY_OPERATORS),
  value: z.string().max(300).default(''),
  /** A dynamic field, such as `item.colour`, whose value is used instead of `value` */
  valueFrom: z.string().max(100).optional(),
});
export type QueryFilterRule = z.output<typeof queryFilterSchema>;

const lenient = <T extends z.ZodType>(schema: T, fallback: z.output<T>) => schema.catch(fallback);

/** Lenient: a value that does not fit is left out, so that a stored page never fails to render */
export const loopQuerySchema = z.object({
  /** `current` shows what the address is about: the archive, the category or the search */
  source: lenient(z.enum(['type', 'current']), 'type'),
  type: lenient(z.string().regex(TYPE_SLUG), 'post'),
  filters: lenient(z.array(queryFilterSchema).max(10), []),
  terms: lenient(z.array(z.string().max(100)).max(20), []),
  /** Only entries that share a category or tag with the current one */
  sameTerms: lenient(z.boolean(), false),
  sortBy: lenient(z.string().max(60), 'createdAt'),
  sortOrder: lenient(z.enum(['asc', 'desc']), 'desc'),
  limit: lenient(z.coerce.number().int().min(1).max(MAX_LOOP_ITEMS), 12),
  skip: lenient(z.coerce.number().int().min(0).max(10_000), 0),
  excludeCurrent: lenient(z.boolean(), false),
  /** Only the entries of the logged-in member */
  mine: lenient(z.boolean(), false),
  pagination: lenient(z.enum(QUERY_PAGINATION), 'none'),
  /** Whether the visitor's choices in the address change it */
  filterable: lenient(z.boolean(), false),
});
export type LoopQuery = z.output<typeof loopQuerySchema>;

/** The parts of an entry that dynamic data can show */
export interface ItemValues {
  title: string;
  slug: string;
  url: string;
  date: string;
  authorName: string;
  fields: Readonly<Record<string, string>>;
  related: Readonly<Record<string, ItemValues>>;
}

/** `title`, `price`, `author.name`, or a field of a related entry such as `client.title` */
export function itemValue(item: ItemValues, path: string): string {
  const [first = '', second] = path.split('.');
  if (second !== undefined) {
    if (first === 'author') return second === 'name' ? item.authorName : '';
    const related = Object.hasOwn(item.related, first) ? item.related[first] : undefined;
    return related ? itemValue(related, second) : '';
  }
  switch (first) {
    case 'title': return item.title;
    case 'slug': return item.slug;
    case 'url': return item.url;
    case 'date': return item.date;
    default: return Object.hasOwn(item.fields, first) ? item.fields[first]! : '';
  }
}
