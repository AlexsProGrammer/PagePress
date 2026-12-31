// The queries of loops, archives and search results. Only published entries are ever returned, and
// only their published values: the index tables follow drafts and are not used here

import { and, asc, desc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import {
  FIELD_KEY, isEmptyValue, loopQuerySchema,
  type ContentType, type FieldDefinition, type LinkValue, type LoopQuery, type QueryFilterRule,
} from '@pagepress/types';
import { db } from './db.js';
import { contentTypes, entries, entryTerms, pages, terms, users } from './schema.js';
import { toContentType } from './content-types.js';
import { resolveField } from './dynamic-data.js';
import { hooks } from './hooks.js';
import { searchIds } from './search-index.js';
import { entryAccessSql, pageAccessSql, PUBLIC, type Audience } from './access.js';
import type { ContentItem, RenderContext } from './render-context.js';
import { isDynamicDataField, systemText, type SiteLanguage } from '@pagepress/types';

/** Kept for one render, so that the types are read once and equal queries run once */
export interface QueryCache {
  types?: Promise<ContentType[]>;
  results: Map<string, Promise<QueryResult>>;
  /** Who the results are for. Without it, only what everyone may see */
  audience: Audience;
  /** Of the page. Without it, the main language */
  lang?: SiteLanguage;
}

/**
 * What a list shows in the language of the page: the entries of that language, and where the site
 * shows the main language in place of a missing translation, those without one
 */
export function languageSql(table: typeof entries | typeof pages, lang: SiteLanguage | undefined): SQL {
  const locale = lang?.locale ?? '';
  if (!locale || !lang?.fallback) return eq(table.locale, locale);
  const name = table === entries ? sql`entries` : sql`pages`;
  return sql`(${table.locale} = ${locale} OR (${table.locale} = '' AND NOT EXISTS (
    SELECT 1 FROM ${name} AS other WHERE other.translation_group = ${table.id} AND other.locale = ${locale}
      AND other.published = 1 AND other.deleted_at IS NULL)))`;
}

/** The language tag for dates and numbers. A site with one language keeps the format of the server */
export const formatTag = (lang: SiteLanguage | undefined) => (lang?.multilingual ? lang.tag : undefined);

export interface QueryResult {
  items: ContentItem[];
  page: number;
  totalPages: number;
}

export const newQueryCache = (audience: Audience = PUBLIC, lang?: SiteLanguage): QueryCache => ({ results: new Map(), audience, lang });

export function typesOf(cache: QueryCache): Promise<ContentType[]> {
  cache.types ??= db.select().from(contentTypes).then((rows) => rows.map(toContentType));
  return cache.types;
}

const plain = (html: string) => html.replace(/<[^>]*>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim();

/** A value as dynamic data shows it */
export function fieldText(field: FieldDefinition, value: unknown, tag?: string): string {
  if (isEmptyValue(value)) return '';
  const label = (one: unknown) => field.options?.find((option) => option.value === one)?.label ?? String(one);
  switch (field.type) {
    case 'richtext': return plain(String(value));
    case 'switch': return systemText(tag, value ? 'Yes' : 'No');
    case 'number': return tag ? new Intl.NumberFormat(tag).format(Number(value)) : String(value);
    case 'date': return new Date(`${String(value)}T00:00:00`).toLocaleDateString(tag);
    case 'select': return (Array.isArray(value) ? value : [value]).map(label).join(', ');
    case 'link': return (value as LinkValue).url ?? '';
    case 'gallery': return String((value as unknown[])[0] ?? '');
    case 'relation':
    case 'group':
    case 'repeater': return '';
    default: return String(value);
  }
}

export interface ItemRow {
  id: string;
  typeId: string;
  title: string;
  slug: string;
  path: string | null;
  data: Record<string, unknown>;
  publishedAt: Date | null;
  createdAt: Date;
  authorName: string | null;
}

export const ITEM_COLUMNS = {
  id: entries.id, typeId: entries.typeId, title: entries.title, slug: entries.slug, path: entries.path,
  data: entries.data, publishedAt: entries.publishedAt, createdAt: entries.createdAt, authorName: users.username,
};

const live = () => and(eq(entries.published, true), isNull(entries.deletedAt))!;

/** The stored values behind an item, for blocks that show more than text */
const sources = new WeakMap<ContentItem, { type: ContentType; data: Record<string, unknown> }>();
export const sourceOf = (item: ContentItem) => sources.get(item);

export function toItem(row: ItemRow, type: ContentType, related: Record<string, ContentItem> = {}, tag?: string): ContentItem {
  const item: ContentItem = {
    id: row.id,
    type: type.slug,
    title: row.title,
    slug: row.slug,
    url: row.path ?? '',
    date: (row.publishedAt ?? row.createdAt).toLocaleDateString(tag),
    authorName: row.authorName ?? '',
    fields: Object.fromEntries(type.fields.map((field) => {
      const value = row.data[field.key];
      if (field.type === 'relation') {
        const titles = (Array.isArray(value) ? value : []).flatMap((id) => related[`${field.key}:${String(id)}`]?.title ?? []);
        return [field.key, titles.join(', ')];
      }
      return [field.key, fieldText(field, value, tag)];
    })),
    related: Object.fromEntries(type.fields.filter((field) => field.type === 'relation').flatMap((field) => {
      const ids = (row.data[field.key] as unknown[] | undefined) ?? [];
      const first = ids.map((id) => related[`${field.key}:${String(id)}`]).find(Boolean);
      return first ? [[field.key, first]] : [];
    })),
  };
  sources.set(item, { type, data: row.data });
  return item;
}

/** The items of rows, with the related entries of all of them read at once */
export async function toItems(rows: ItemRow[], cache: QueryCache): Promise<ContentItem[]> {
  const types = new Map((await typesOf(cache)).map((type) => [type.id, type]));
  const wanted = new Set<string>();
  for (const row of rows) {
    for (const field of types.get(row.typeId)?.fields ?? []) {
      if (field.type === 'relation') for (const id of (row.data[field.key] as unknown[] | undefined) ?? []) wanted.add(String(id));
    }
  }
  const found = wanted.size === 0 ? [] : await db.select(ITEM_COLUMNS).from(entries)
    .leftJoin(users, eq(users.id, entries.authorId))
    .where(and(inArray(entries.id, [...wanted]), live(), entryAccessSql([...types.values()], cache.audience)));
  const targets = new Map(found.map((row) => [row.id, row]));

  return rows.map((row) => {
    const type = types.get(row.typeId)!;
    const related: Record<string, ContentItem> = {};
    for (const field of type.fields.filter((one) => one.type === 'relation')) {
      for (const id of (row.data[field.key] as unknown[] | undefined) ?? []) {
        const target = targets.get(String(id));
        const targetType = target && types.get(target.typeId);
        if (target && targetType) related[`${field.key}:${target.id}`] = toItem(target, targetType, {}, formatTag(cache.lang));
      }
    }
    return toItem(row, type, related, formatTag(cache.lang));
  });
}

const jsonPath = (key: string) => `$."${key}"`;
const like = (value: string) => `%${value.replace(/[\\%_]/g, '\\$&')}%`;

/** A test of one field. `json_each` gives one row for a single value and one per value of a list */
function fieldCondition(field: FieldDefinition, { op, value }: QueryFilterRule): SQL | null {
  let compared: string | number = value;
  if (field.type === 'number') compared = Number(value);
  else if (field.type === 'switch') compared = ['true', '1', 'yes', 'on'].includes(value.toLowerCase()) ? 1 : 0;
  if (value === '' || (typeof compared === 'number' && !Number.isFinite(compared))) return null;
  const column = field.type === 'link' ? sql`json_extract(one.value, '$.url')` : sql`one.value`;
  const test = op === 'contains' ? sql`${column} LIKE ${like(value)} ESCAPE '\\'`
    : op === 'gte' ? sql`${column} >= ${compared}`
    : op === 'lte' ? sql`${column} <= ${compared}`
    : sql`${column} = ${compared}`;
  // A link is one object, not a list
  const source = field.type === 'link'
    ? sql`(SELECT json_extract(${entries.data}, ${jsonPath(field.key)}) AS value) AS one`
    : sql`json_each(${entries.data}, ${jsonPath(field.key)}) AS one`;
  const exists = sql`EXISTS (SELECT 1 FROM ${source} WHERE ${test})`;
  return op === 'ne' ? sql`NOT ${exists}` : exists;
}

/** What the visitor chose in a filter block: `term`, `f_<field>`, `min_<field>`, `max_<field>`, `sort` */
export function visitorChoices(query: LoopQuery, params: Readonly<Record<string, string>>): LoopQuery {
  if (!query.filterable) return query;
  const filters = [...query.filters];
  let { sortBy, sortOrder, terms: chosen } = query;
  for (const [name, value] of Object.entries(params).slice(0, 30)) {
    const match = /^(f|min|max)_(.+)$/.exec(name);
    if (match && FIELD_KEY.test(match[2]!) && value && value.length <= 300) {
      filters.push({ field: match[2]!, op: match[1] === 'min' ? 'gte' : match[1] === 'max' ? 'lte' : 'eq', value });
    }
  }
  if (params.term && params.term.length <= 100) chosen = [params.term];
  const sort = /^([a-zA-Z][a-zA-Z0-9_]{0,39}):(asc|desc)$/.exec(params.sort ?? '');
  if (sort) {
    sortBy = sort[1]!;
    sortOrder = sort[2] as 'asc' | 'desc';
  }
  return { ...query, filters, terms: chosen, sortBy, sortOrder };
}

const SORT_COLUMNS = { title: entries.title, createdAt: entries.createdAt, updatedAt: entries.updatedAt, publishedAt: entries.publishedAt };

export interface Run {
  query: LoopQuery;
  page: number;
  /** The entry the loop is in, for "without the current entry" and "same category" */
  currentId?: string;
  termId?: string;
  /** Of a search: these entries, in this order */
  ids?: string[];
  /** Words that the title or a value must hold */
  text?: string;
}

export async function runQuery(type: ContentType | null, { query, page, currentId, termId, ids, text }: Run, cache: QueryCache): Promise<QueryResult> {
  const conditions: SQL[] = [live(), languageSql(entries, cache.lang), entryAccessSql(type ? [type] : await typesOf(cache), cache.audience)];
  if (query.mine) conditions.push(cache.audience.member ? eq(entries.memberId, cache.audience.member.id) : sql`0`);
  if (text) conditions.push(sql`(${entries.title} LIKE ${like(text)} ESCAPE '\\' OR EXISTS (SELECT 1 FROM json_each(${entries.data}) AS word WHERE word.value LIKE ${like(text)} ESCAPE '\\'))`);
  if (type) conditions.push(eq(entries.typeId, type.id));
  if (ids) conditions.push(ids.length ? inArray(entries.id, ids) : sql`0`);
  if (termId) conditions.push(sql`${entries.id} IN (SELECT ${entryTerms.entryId} FROM ${entryTerms} WHERE ${entryTerms.termId} = ${termId})`);
  if (query.terms.length > 0) {
    conditions.push(sql`${entries.id} IN (SELECT ${entryTerms.entryId} FROM ${entryTerms} WHERE ${inArray(entryTerms.termId, query.terms)}
      OR ${entryTerms.termId} IN (SELECT ${terms.id} FROM ${terms} WHERE ${inArray(terms.slug, query.terms)}))`);
  }
  if (query.sameTerms) {
    conditions.push(currentId
      ? sql`${entries.id} IN (SELECT ${entryTerms.entryId} FROM ${entryTerms} WHERE ${entryTerms.termId} IN
          (SELECT term_id FROM entry_terms WHERE entry_id = ${currentId}))`
      : sql`0`);
  }
  if (query.excludeCurrent && currentId) conditions.push(sql`${entries.id} <> ${currentId}`);
  for (const rule of query.filters) {
    const field = type?.fields.find((one) => one.key === rule.field);
    const condition = field ? fieldCondition(field, rule) : null;
    if (condition) conditions.push(condition);
  }

  const paged = query.pagination !== 'none';
  const current = paged ? page : 1;
  const where = and(...conditions);
  const order = query.sortOrder === 'asc' ? asc : desc;
  const sortField = query.sortBy in SORT_COLUMNS ? undefined : type?.fields.find((field) => field.key === query.sortBy);
  const value = sortField ? sql`json_extract(${entries.data}, ${jsonPath(sortField.key)})` : null;
  const ranking = ids?.length
    ? [sql`CASE ${entries.id} ${sql.join(ids.map((id, index) => sql`WHEN ${id} THEN ${index}`), sql` `)} END`]
    : value
      ? [sql`${value} IS NULL`, order(value), asc(entries.id)]
      : [order(SORT_COLUMNS[query.sortBy as keyof typeof SORT_COLUMNS] ?? entries.createdAt), asc(entries.id)];
  const offset = query.skip + (current - 1) * query.limit;

  const rows = await db.select({ ...ITEM_COLUMNS, total: sql<number>`count(*) OVER ()`.mapWith(Number) }).from(entries)
    .leftJoin(users, eq(users.id, entries.authorId))
    .where(where).orderBy(...ranking).limit(query.limit).offset(offset);
  let total = rows[0]?.total ?? 0;
  if (rows.length === 0 && offset > 0) {
    total = (await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(entries).where(where))[0]?.n ?? 0;
  }
  return {
    items: await toItems(rows, cache),
    page: current,
    totalPages: paged ? Math.max(1, Math.ceil(Math.max(0, total - query.skip) / query.limit)) : 1,
  };
}

/** `?page=` as a number from 1 */
export function pageNumber(params: Readonly<Record<string, string>> | undefined): number {
  const number = Number(params?.page);
  return Number.isInteger(number) && number > 0 && number <= 100_000 ? number : 1;
}

/** The results of a loop with these settings, as the current render sees them */
export async function loopResults(
  settings: unknown,
  context: RenderContext,
  current: ContentItem | null,
  cache: QueryCache,
): Promise<QueryResult & { query: LoopQuery }> {
  let query = visitorChoices(loopQuerySchema.parse(settings), context.query ?? {});
  if (hooks.filters.has('content.query')) {
    query = loopQuerySchema.parse(await hooks.filters.apply('content.query', query, context));
  }
  // Values that come from the current page or entry
  query = {
    ...query,
    filters: query.filters.map((rule) => (rule.valueFrom && isDynamicDataField(rule.valueFrom)
      ? { ...rule, value: resolveField(rule.valueFrom, { ...context, item: current }) }
      : rule)),
  };
  // A filter whose value is missing would show everything instead of nothing
  const impossible = query.filters.some((rule) => rule.valueFrom && rule.value === '');

  const archive = query.source === 'current' ? context.archive : undefined;
  const slug = query.source === 'current' ? archive?.type : query.type;
  const type = (await typesOf(cache)).find((one) => one.slug === slug) ?? null;
  const search = archive?.search !== undefined;
  const nothing = impossible || (query.source === 'current' && !archive) || (!search && !type);
  if (nothing) return { items: [], page: 1, totalPages: 1, query };

  const run: Run = {
    query,
    page: pageNumber(context.query),
    currentId: current?.id ?? context.page?.id,
    termId: archive?.term?.id,
  };
  const key = JSON.stringify([slug, run]);
  let result = cache.results.get(key);
  if (!result) {
    result = search
      ? searchResults(archive.search!, run, cache)
      : runQuery(type, run, cache);
    cache.results.set(key, result);
  }
  return { ...(await result), query };
}

/** What the site search found: pages and entries, the best first */
/** Only the hits the audience may see, so that neither the list nor its number of pages tells of others */
async function visibleHits(hits: Awaited<ReturnType<typeof searchIds>>, cache: QueryCache) {
  if (hits.length === 0) return hits;
  const ids = (kind: 'entry' | 'page') => hits.filter((hit) => hit.kind === kind).map((hit) => hit.id);
  const types = await typesOf(cache);
  const visible = new Set([
    ...await db.select({ id: entries.id }).from(entries)
      .where(and(inArray(entries.id, ids('entry')), live(), languageSql(entries, cache.lang), entryAccessSql(types, cache.audience))),
    ...await db.select({ id: pages.id }).from(pages)
      .where(and(inArray(pages.id, ids('page')), languageSql(pages, cache.lang), pageAccessSql(cache.audience))),
  ].map((row) => row.id));
  return hits.filter((hit) => visible.has(hit.id));
}

async function searchResults(text: string, run: Run, cache: QueryCache): Promise<QueryResult> {
  const found = await visibleHits(await searchIds(text), cache);
  const limit = run.query.pagination === 'none' ? run.query.limit : run.query.limit;
  const page = run.query.pagination === 'none' ? 1 : run.page;
  const shown = found.slice((page - 1) * limit, page * limit);
  const entryIds = shown.filter((hit) => hit.kind === 'entry').map((hit) => hit.id);
  const pageIds = shown.filter((hit) => hit.kind === 'page').map((hit) => hit.id);

  const entryRows = entryIds.length === 0 ? [] : await db.select(ITEM_COLUMNS).from(entries)
    .leftJoin(users, eq(users.id, entries.authorId)).where(and(inArray(entries.id, entryIds), live()));
  const pageRows = pageIds.length === 0 ? [] : await db.select({
    id: pages.id, title: pages.title, slug: pages.slug, path: pages.path, isHomepage: pages.isHomepage,
  }).from(pages).where(and(inArray(pages.id, pageIds), eq(pages.published, true), eq(pages.type, 'page'), isNull(pages.deletedAt)));

  const byId = new Map<string, ContentItem>((await toItems(entryRows, cache)).map((item) => [item.id, item]));
  for (const row of pageRows) {
    byId.set(row.id, {
      id: row.id, type: 'page', title: row.title, slug: row.slug, url: row.isHomepage ? '/' : (row.path ?? ''),
      date: '', authorName: '', fields: {}, related: {},
    });
  }
  return {
    items: shown.flatMap((hit) => byId.get(hit.id) ?? []),
    page,
    totalPages: run.query.pagination === 'none' ? 1 : Math.max(1, Math.ceil(found.length / limit)),
  };
}
