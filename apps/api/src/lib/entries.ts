// Entries of content types. Drafts, publishing, revisions and the conflict check are the ones of pages
// (lib/page-service.ts), with the field values next to the body

import { randomUUID } from 'crypto';
import { isDeepStrictEqual } from 'util';
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, ne, sql, type SQL } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import {
  buildEntrySchema, defaultValues, type ContentType, type FieldDefinition, type TakenAddress,
} from '@pagepress/types';
import type { EntryValue, Origin, PageSaveReason } from '@pagepress/plugin-sdk';
import { db } from './db.js';
import { hooks } from './hooks.js';
import {
  contentTypes, entries, entryIndex, entryRelations, entryRevisions, entryTerms, pages, terms, type Entry, type Page,
} from './schema.js';
import {
  autosaveRevision, getPage, publishPage, versionConflict, assertVersion, workingContent, type DocumentStore, type PageActor,
} from './page-service.js';
import { getType, getTypeById } from './content-types.js';
import { indexStatements } from './entry-index.js';
import { baseOfType, loadAddressRows, planAddresses, runBatch, syncAddresses, type AddressRow } from './page-paths.js';
import { getSettings } from './settings-service.js';
import { generateSlug, isValidSlug } from './slug.js';
import { assertCodeAllowed, guardContent } from './code-guard.js';
import { sanitizeRichText } from './content-safety.js';
import { assertValidTree } from './content-tree.js';
import { AppError, badRequest, conflict, notFound } from './errors.js';

type Data = Record<string, unknown>;

/** An entry with what its type says, as the document functions use it */
export type LoadedEntry = Entry & { type: string; fields: FieldDefinition[]; typeInfo: ContentType };

const asEntry = (page: Page) => page as unknown as LoadedEntry;

async function load(row: Entry): Promise<LoadedEntry> {
  const typeInfo = await getTypeById(row.typeId);
  return { ...row, type: typeInfo.slug, fields: typeInfo.fields, typeInfo };
}

/** What the hooks get */
export function hookEntry(entry: LoadedEntry) {
  return {
    id: entry.id, type: entry.type, title: entry.title, slug: entry.slug, path: entry.path,
    published: entry.published, data: entry.data, contentJson: entry.contentJson,
  };
}

async function beforeSaveEntry(
  value: EntryValue,
  ctx: { entryId: string | null; type: string; user: PageActor; reason: PageSaveReason },
): Promise<EntryValue> {
  const result = await hooks.filters.apply('entry.beforeSave', value, ctx);
  if (result.contentJson !== value.contentJson) assertValidTree(result.contentJson);
  return result;
}

async function emitSaved(id: string, user: PageActor, reason: PageSaveReason): Promise<void> {
  if (!hooks.actions.has('entry.saved')) return;
  await hooks.actions.emit('entry.saved', { entry: hookEntry(await getEntry(id)), user, reason });
}

export const ENTRY_STORE: DocumentStore = {
  table: entries as unknown as typeof pages,
  revisions: entryRevisions as unknown as DocumentStore['revisions'],
  name: 'Entry',
  hasData: true,
  decorate: async (row) => (await load(row as unknown as Entry)) as unknown as Page,
  beforeSave: async (actor, page, contentJson, reason) => {
    const entry = asEntry(page);
    return (await beforeSaveEntry(
      { title: entry.title, data: entry.draftData ?? entry.data, contentJson },
      { entryId: entry.id, type: entry.type, user: actor, reason },
    )).contentJson;
  },
  // Required fields are checked here, because drafts may leave them empty
  beforePublish: (page) => {
    const entry = asEntry(page);
    parseData(entry.fields, entry.draftData ?? entry.data, {}, false);
  },
  saved: emitSaved,
  published: async (id, actor, event) => {
    await copySharedValues(id);
    await hooks.actions.emit('entry.published', { ...event, entry: hookEntry(await getEntry(id)), user: actor });
  },
  reindex: (page, data) => indexStatements(asEntry(page).fields, page.id, data, page.version),
};

/** Fields that are shared by all languages take the values of the language that was just published */
async function copySharedValues(id: string): Promise<void> {
  const [row] = await db.select().from(entries).where(eq(entries.id, id));
  if (!row?.translationGroup) return;
  const { fields } = await getTypeById(row.typeId);
  const shared = fields.filter((field) => field.shared).map((field) => field.key);
  if (shared.length === 0) return;
  const take = (data: Data): Data => ({
    ...data, ...Object.fromEntries(shared.flatMap((key) => (row.data[key] === undefined ? [] : [[key, row.data[key]]]))),
  });

  const others = await db.select().from(entries).where(and(eq(entries.translationGroup, row.translationGroup), ne(entries.id, id)));
  const statements = others.flatMap((other): BatchItem<'sqlite'>[] => {
    const data = take(other.data);
    const draftData = other.draftData && take(other.draftData);
    return [
      db.update(entries).set({ data, draftData }).where(eq(entries.id, other.id)),
      ...indexStatements(fields, other.id, draftData ?? data),
    ];
  });
  if (statements.length > 0) await runBatch(statements);
}

export async function getEntry(id: string): Promise<LoadedEntry> {
  return asEntry(await getPage(id, ENTRY_STORE));
}

// ─── Values ────────────────────────────────────────────────────────────

function sanitizeValues(fields: FieldDefinition[], data: Data): Data {
  const result = { ...data };
  for (const field of fields) {
    const value = result[field.key];
    if (field.type === 'richtext' && typeof value === 'string') result[field.key] = sanitizeRichText(value);
    else if (field.type === 'group' && value && typeof value === 'object') {
      result[field.key] = sanitizeValues(field.fields ?? [], value as Data);
    } else if (field.type === 'repeater' && Array.isArray(value)) {
      result[field.key] = value.map((item) => sanitizeValues(field.fields ?? [], item as Data));
    }
  }
  return result;
}

/** Check the values that were sent. Stored values that no field has any more are kept */
export function parseData(fields: FieldDefinition[], input: unknown, stored: Data, draft: boolean): Data {
  const parsed = buildEntrySchema(fields, { draft }).parse(input);
  const keys = new Set(fields.map((field) => field.key));
  const kept = Object.fromEntries(Object.entries(stored).filter(([key]) => !keys.has(key)));
  const values = Object.fromEntries(Object.entries(parsed).filter(([, value]) => value !== undefined));
  return sanitizeValues(fields, { ...kept, ...values });
}

/** Every reference points at an entry of the right type that is not in the trash, or was there before */
async function assertRelations(fields: FieldDefinition[], data: Data, stored: Data): Promise<void> {
  for (const field of fields.filter((one) => one.type === 'relation')) {
    const before = new Set((stored[field.key] as string[] | undefined) ?? []);
    const added = ((data[field.key] as string[] | undefined) ?? []).filter((id) => !before.has(id));
    if (added.length === 0) continue;
    const target = await getType(field.target!);
    const found = await db.select({ id: entries.id }).from(entries)
      .where(and(inArray(entries.id, added), eq(entries.typeId, target.id), isNull(entries.deletedAt)));
    if (found.length !== new Set(added).size) throw badRequest(`"${field.label}" refers to an entry that does not exist`);
  }
}

// ─── Addresses ─────────────────────────────────────────────────────────

async function slugTaken(typeId: string, slug: string, ownId?: string, locale?: string): Promise<boolean> {
  const [row] = await db.select({ id: entries.id }).from(entries)
    .where(and(
      eq(entries.typeId, typeId), eq(entries.slug, slug), ownId ? ne(entries.id, ownId) : undefined,
      // Each language has its own addresses. A new entry is in the main language
      eq(entries.locale, locale ?? (ownId ? sql`coalesce((SELECT locale FROM entries WHERE id = ${ownId}), '')` : '')),
    ));
  return !!row;
}

export async function uniqueSlug(typeId: string, title: string, locale = ''): Promise<string> {
  const base = generateSlug(title) || 'entry';
  let slug = base;
  for (let n = 2; await slugTaken(typeId, slug, undefined, locale); n++) slug = `${base}-${n}`;
  return slug;
}

async function chooseSlug(typeId: string, requested: string | undefined, title: string, ownId?: string): Promise<string> {
  if (!requested) return uniqueSlug(typeId, title);
  if (!isValidSlug(requested)) throw badRequest('Invalid slug format. Use lowercase letters, numbers, and hyphens only.');
  if (await slugTaken(typeId, requested, ownId)) throw conflict('Slug already in use');
  return requested;
}

async function addressRow(type: ContentType, id: string, slug: string, published: boolean): Promise<AddressRow> {
  const { blogBasePath } = await getSettings();
  return { id, slug, published, parentId: null, type: 'entry', base: baseOfType(type, blogBasePath), path: null };
}

// ─── Writing ───────────────────────────────────────────────────────────

export interface EntryInput {
  title: string;
  slug?: string;
  data?: Data;
  contentJson?: Data;
  published?: boolean;
  termIds?: string[];
  /** The member who owns it */
  memberId?: string;
}

async function termStatements(type: ContentType, entryId: string, termIds: string[] | undefined): Promise<BatchItem<'sqlite'>[]> {
  if (termIds === undefined) return [];
  const statements: BatchItem<'sqlite'>[] = [db.delete(entryTerms).where(eq(entryTerms.entryId, entryId))];
  const ids = [...new Set(termIds)];
  if (ids.length === 0) return statements;
  const found = await db.select({ id: terms.id, slug: sql<string>`(SELECT slug FROM taxonomies WHERE id = ${terms.taxonomyId})` })
    .from(terms).where(inArray(terms.id, ids));
  if (found.length !== ids.length || found.some((term) => !type.settings.taxonomies.includes(term.slug))) {
    throw badRequest('A category or tag does not belong to this type');
  }
  statements.push(db.insert(entryTerms).values(ids.map((termId) => ({ entryId, termId }))));
  return statements;
}

export async function createEntry(actor: PageActor, type: ContentType, input: EntryInput): Promise<LoadedEntry> {
  const published = input.published ?? false;
  if (input.contentJson && !type.settings.builder) throw badRequest('This type has no builder content');
  assertValidTree(input.contentJson ?? {});
  const data = parseData(type.fields, { ...defaultValues(type.fields), ...input.data }, {}, !published);
  await assertRelations(type.fields, data, {});
  const contentJson = guardContent(actor, null, input.contentJson ?? {});
  const value = await beforeSaveEntry({ title: input.title, data, contentJson }, { entryId: null, type: type.slug, user: actor, reason: 'create' });

  const id = randomUUID();
  const slug = await chooseSlug(type.id, input.slug, value.title);
  const plan = await planAddresses([...await loadAddressRows(), await addressRow(type, id, slug, published)]);
  const now = new Date();
  await runBatch([
    db.insert(entries).values({
      id, typeId: type.id, title: value.title, slug, data: value.data,
      contentJson: type.settings.builder ? value.contentJson : null,
      published, publishedAt: published ? now : null, authorId: actor.id, memberId: input.memberId ?? null, createdAt: now, updatedAt: now,
    }),
    ...indexStatements(type.fields, id, value.data),
    ...await termStatements(type, id, input.termIds),
    ...plan.statements,
    ...(published ? [db.insert(entryRevisions).values({
      id: randomUUID(), pageId: id, contentJson: value.contentJson, data: value.data, title: value.title,
      kind: 'publish', createdBy: actor.id, createdAt: now,
    })] : []),
  ]);
  await emitSaved(id, actor, 'create');
  const entry = await getEntry(id);
  if (published) await hooks.actions.emit('entry.published', { entry: hookEntry(entry), user: actor });
  return entry;
}

export interface EntryUpdate {
  title?: string;
  slug?: string;
  termIds?: string[];
  /** Saved as a draft. Needs `baseVersion` */
  data?: Data;
  baseVersion?: number;
}

/** Title, address, templates and terms apply at once. Field values go to the draft */
export async function updateEntry(actor: PageActor, entry: LoadedEntry, update: EntryUpdate): Promise<LoadedEntry> {
  const type = entry.typeInfo;
  const page = entry as unknown as Page;
  const working = entry.draftData ?? entry.data;
  let data: Data | undefined;
  if (update.data !== undefined) {
    if (update.baseVersion === undefined) throw badRequest('baseVersion is required to save field values');
    await assertVersion(page, update.baseVersion, ENTRY_STORE);
    data = parseData(type.fields, update.data, working, true);
    await assertRelations(type.fields, data, working);
  }
  const value = await beforeSaveEntry(
    { title: update.title ?? entry.title, data: data ?? working, contentJson: workingContent(page) },
    { entryId: entry.id, type: type.slug, user: actor, reason: data ? 'draft' : 'update' },
  );
  if (data) data = value.data;

  const slug = update.slug === undefined || update.slug === entry.slug
    ? entry.slug : await chooseSlug(type.id, update.slug, value.title, entry.id);
  const rows = (await loadAddressRows()).map((row) => (row.id === entry.id ? { ...row, slug } : row));
  const plan = await planAddresses(rows);

  const changed = data !== undefined && !isDeepStrictEqual(data, working);
  const now = new Date();
  const write = db.update(entries).set({
    title: value.title, slug, updatedAt: now,
    ...(changed ? {
      draftData: isDeepStrictEqual(data, entry.data) ? null : data!,
      version: entry.version + 1, draftSavedBy: actor.id, draftSavedAt: now,
    } : {}),
  }).where(and(eq(entries.id, entry.id), eq(entries.version, entry.version)));
  const reindex = changed ? indexStatements(type.fields, entry.id, data!, entry.version) : [];
  const results = await runBatch([...reindex, write, ...await termStatements(type, entry.id, update.termIds), ...plan.statements]);
  if ((results[reindex.length] as { rowsAffected: number }).rowsAffected === 0) throw await versionConflict(entry.id, ENTRY_STORE);

  const saved = await getEntry(entry.id);
  if (changed) await autosaveRevision(saved as unknown as Page, workingContent(saved), actor.id, ENTRY_STORE);
  await emitSaved(entry.id, actor, data ? 'draft' : 'update');
  return saved;
}

export async function publishEntry(actor: PageActor, entry: LoadedEntry, baseVersion?: number, event: { ip?: string; bulk?: boolean } = {}): Promise<void> {
  await publishPage(actor, entry as unknown as Page, baseVersion, ENTRY_STORE, event);
}

export async function unpublishEntry(entry: LoadedEntry, event: Origin & { bulk?: boolean }): Promise<void> {
  await db.update(entries).set({ published: false, updatedAt: new Date() }).where(eq(entries.id, entry.id));
  await syncAddresses();
  await hooks.actions.emit('entry.unpublished', { ...event, entry: hookEntry(await getEntry(entry.id)) });
}

export async function duplicateEntry(actor: PageActor, entry: LoadedEntry): Promise<LoadedEntry> {
  const contentJson = workingContent(entry as unknown as Page);
  const data = entry.draftData ?? entry.data;
  // Copying code is adding code
  assertCodeAllowed(actor, contentJson, contentJson);
  const value = await beforeSaveEntry(
    { title: `${entry.title} (Copy)`, data, contentJson },
    { entryId: null, type: entry.type, user: actor, reason: 'duplicate' },
  );
  const id = randomUUID();
  const slug = await uniqueSlug(entry.typeId, value.title, entry.locale);
  const plan = await planAddresses([...await loadAddressRows(), { ...await addressRow(entry.typeInfo, id, slug, false), locale: entry.locale }]);
  const assigned = await db.select().from(entryTerms).where(eq(entryTerms.entryId, entry.id));
  const now = new Date();
  await runBatch([
    db.insert(entries).values({
      id, typeId: entry.typeId, title: value.title, slug, data: value.data,
      contentJson: entry.typeInfo.settings.builder ? value.contentJson : null,
      settings: entry.settings,
      access: entry.access,
      locale: entry.locale,
      authorId: actor.id, createdAt: now, updatedAt: now,
    }),
    ...indexStatements(entry.fields, id, value.data),
    ...(assigned.length > 0 ? [db.insert(entryTerms).values(assigned.map((row) => ({ entryId: id, termId: row.termId })))] : []),
    ...plan.statements,
  ]);
  await emitSaved(id, actor, 'duplicate');
  return getEntry(id);
}

// ─── Trash ─────────────────────────────────────────────────────────────

export async function trashEntries(list: LoadedEntry[], event: Origin & { bulk?: boolean }): Promise<void> {
  if (list.length === 0) return;
  const gone = new Set(list.map((entry) => entry.id));
  const plan = await planAddresses((await loadAddressRows()).filter((row) => !gone.has(row.id)));
  const now = new Date();
  await runBatch([
    ...list.map((entry) => db.update(entries).set({
      deletedAt: now, trashed: { slug: entry.slug, published: entry.published },
      slug: `~${entry.id}`, published: false, path: null, scheduledAt: null,
    }).where(eq(entries.id, entry.id))),
    ...plan.statements,
  ]);
  for (const entry of list) {
    await hooks.actions.emit('entry.deleted', { ...event, entry: hookEntry({ ...entry, published: false, path: null }) });
  }
}

/** Like restorePages: if an address is taken, nothing is restored and the 409 names it */
export async function restoreEntries(ids: string[], slugs: Map<string, string>, mayPublish: (entry: LoadedEntry) => boolean): Promise<void> {
  if (ids.length === 0) return;
  const found = await db.select().from(entries).where(and(inArray(entries.id, ids), isNotNull(entries.deletedAt)));
  if (found.length !== ids.length) throw notFound('Not in the trash any more');

  const rows = await loadAddressRows();
  const used = new Set<string>();
  const taken: TakenAddress[] = [];
  const restored: Array<{ row: AddressRow }> = [];
  for (const raw of found) {
    const entry = await load(raw);
    const slug = slugs.get(entry.id) ?? entry.trashed?.slug ?? entry.id;
    if (slugs.has(entry.id) && !isValidSlug(slug)) throw badRequest('Invalid slug format. Use lowercase letters, numbers, and hyphens only.');
    const key = `${entry.typeId}/${entry.locale}/${slug}`;
    if (used.has(key) || await slugTaken(entry.typeId, slug, entry.id)) {
      taken.push({ id: entry.id, title: entry.title, slug, suggestion: await uniqueSlug(entry.typeId, slug, entry.locale) });
    }
    used.add(key);
    const published = mayPublish(entry) && (entry.trashed?.published ?? false);
    restored.push({ row: { ...await addressRow(entry.typeInfo, entry.id, slug, published), locale: entry.locale } });
  }
  if (taken.length > 0) throw new AppError(409, 'CONFLICT', 'The address is taken. Choose a new one', { taken });

  const plan = await planAddresses([...rows, ...restored.map(({ row }) => row)]);
  await runBatch([
    ...restored.map(({ row }) => db.update(entries)
      .set({ deletedAt: null, trashed: null, slug: row.slug, published: row.published })
      .where(eq(entries.id, row.id))),
    ...plan.statements,
  ]);
}

/** The values without references to the entries in `gone` */
function withoutReferences(fields: FieldDefinition[], data: Data, gone: Set<string>): Data {
  const result = { ...data };
  for (const field of fields.filter((one) => one.type === 'relation')) {
    const value = result[field.key];
    if (Array.isArray(value)) result[field.key] = value.filter((id) => !gone.has(String(id)));
  }
  return result;
}

/** Delete trashed entries for good, and every reference to them */
export async function purgeEntries(ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const found = await db.select({ id: entries.id }).from(entries).where(and(inArray(entries.id, ids), isNotNull(entries.deletedAt)));
  const gone = new Set(found.map((row) => row.id));
  if (gone.size === 0) return 0;
  const list = [...gone];

  const statements: BatchItem<'sqlite'>[] = [];
  const referring = await db.selectDistinct({ id: entryRelations.fromId }).from(entryRelations).where(inArray(entryRelations.toId, list));
  // Published and draft values can refer to different entries, and only the working ones are in the table
  const candidates = await db.select().from(entries).where(sql`${entries.id} IN (
    SELECT id FROM entries e WHERE ${sql.join(list.map((id) => sql`instr(e.data || COALESCE(e.draft_data, ''), ${id}) > 0`), sql` OR `)}
  )`);
  const affected = new Set([...referring.map((row) => row.id), ...candidates.map((row) => row.id)].filter((id) => !gone.has(id)));
  for (const id of affected) {
    const [row] = await db.select().from(entries).where(eq(entries.id, id));
    if (!row) continue;
    const { fields } = await getTypeById(row.typeId);
    statements.push(db.update(entries).set({
      data: withoutReferences(fields, row.data, gone),
      draftData: row.draftData && withoutReferences(fields, row.draftData, gone),
    }).where(eq(entries.id, id)));
  }
  await runBatch([
    ...statements,
    db.delete(entryRelations).where(inArray(entryRelations.toId, list)),
    db.delete(entryRelations).where(inArray(entryRelations.fromId, list)),
    db.delete(entryIndex).where(inArray(entryIndex.entryId, list)),
    db.delete(entryTerms).where(inArray(entryTerms.entryId, list)),
    db.delete(entryRevisions).where(inArray(entryRevisions.pageId, list)),
    db.delete(entries).where(inArray(entries.id, list)),
  ]);
  return gone.size;
}

// ─── Lists ─────────────────────────────────────────────────────────────

export interface EntryFilter {
  field: string;
  op: 'eq' | 'gte' | 'lte' | 'contains';
  value: string;
}

export interface EntryQuery {
  page: number;
  limit: number;
  search?: string;
  published?: boolean;
  changed?: boolean;
  term?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  filters?: EntryFilter[];
}

const SORT_COLUMNS = { title: entries.title, createdAt: entries.createdAt, updatedAt: entries.updatedAt, publishedAt: entries.publishedAt };

/** Which column of entry_index a field is in */
function indexColumn(field: FieldDefinition) {
  if (field.type === 'number' || field.type === 'switch') return entryIndex.numberValue;
  if (field.type === 'date') return entryIndex.dateValue;
  return entryIndex.textValue;
}

function fieldOf(type: ContentType, key: string): FieldDefinition {
  const field = type.fields.find((one) => one.key === key);
  if (!field) throw badRequest(`This type has no field "${key}"`);
  return field;
}

export function filterCondition(type: ContentType, { field: key, op, value }: EntryFilter): SQL {
  const field = fieldOf(type, key);
  const column = indexColumn(field);
  let compared: string | number = value;
  if (column === entryIndex.numberValue) {
    compared = field.type === 'switch' ? (value === 'true' || value === '1' ? 1 : 0) : Number(value);
    if (!Number.isFinite(compared)) throw badRequest(`"${value}" is not a number`);
  }
  const test = op === 'contains'
    ? sql`${column} LIKE ${`%${value.replace(/[\\%_]/g, '\\$&')}%`} ESCAPE '\\'`
    : op === 'eq' ? sql`${column} = ${compared}` : op === 'gte' ? sql`${column} >= ${compared}` : sql`${column} <= ${compared}`;
  return sql`${entries.id} IN (SELECT ${entryIndex.entryId} FROM ${entryIndex} WHERE ${entryIndex.field} = ${key} AND ${test})`;
}

export async function listEntries(type: ContentType, query: EntryQuery) {
  const { page, limit, search, published, changed, term, sortBy = type.settings.sortBy, sortOrder = type.settings.sortOrder } = query;
  const conditions: SQL[] = [eq(entries.typeId, type.id), isNull(entries.deletedAt)];
  if (search) conditions.push(sql`${entries.title} LIKE ${`%${search.replace(/[\\%_]/g, '\\$&')}%`} ESCAPE '\\'`);
  if (published !== undefined) conditions.push(eq(entries.published, published));
  if (changed !== undefined) {
    const has = sql`(${entries.draftJson} IS NOT NULL OR ${entries.draftData} IS NOT NULL)`;
    conditions.push(changed ? has : sql`NOT ${has}`);
  }
  if (term) conditions.push(sql`${entries.id} IN (SELECT ${entryTerms.entryId} FROM ${entryTerms} WHERE ${entryTerms.termId} = ${term})`);
  for (const filter of query.filters ?? []) conditions.push(filterCondition(type, filter));
  const where = and(...conditions);

  const order = sortOrder === 'asc' ? asc : desc;
  const columns = {
    id: entries.id, title: entries.title, slug: entries.slug, path: entries.path, published: entries.published, locale: entries.locale,
    scheduledAt: entries.scheduledAt, authorId: entries.authorId, createdAt: entries.createdAt, updatedAt: entries.updatedAt,
    data: sql<string>`COALESCE(${entries.draftData}, ${entries.data})`,
    hasDraft: sql<boolean>`(${entries.draftJson} IS NOT NULL OR ${entries.draftData} IS NOT NULL)`.mapWith(Boolean),
    authorUsername: sql<string | null>`(SELECT username FROM users WHERE users.id = ${entries.authorId})`,
  };
  const [{ total } = { total: 0 }] = await db.select({ total: count() }).from(entries).where(where);
  const sorted = sortBy in SORT_COLUMNS ? null : type.fields.find((field) => field.key === sortBy);
  // The value of a field is looked up by the entry: the `+` keeps SQLite from walking the index of the
  // field instead, once for every entry. Entries without a value come last
  const value = sorted
    ? sql`(SELECT min(${indexColumn(sorted)}) FROM ${entryIndex} WHERE ${entryIndex.entryId} = ${entries.id} AND +${entryIndex.field} = ${sorted.key})`
    : null;
  const rows = await db.select(columns).from(entries).where(where)
    .orderBy(...(value
      ? [sql`${value} IS NULL`, order(value), asc(entries.id)]
      : [order(SORT_COLUMNS[sortBy as keyof typeof SORT_COLUMNS] ?? entries.createdAt), asc(entries.id)]))
    .limit(limit).offset((page - 1) * limit);

  return {
    entries: rows.map((row) => ({ ...row, type: type.slug, data: JSON.parse(row.data) as Data })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

/** Titles of entries, to show what a relation refers to */
export async function entryTitles(ids: string[]) {
  if (ids.length === 0) return [];
  return db.select({ id: entries.id, title: entries.title, path: entries.path, published: entries.published, deleted: sql<boolean>`${entries.deletedAt} IS NOT NULL`.mapWith(Boolean) })
    .from(entries).where(inArray(entries.id, ids));
}

/** Rebuild entry_index and entry_relations from the entries. Returns how many entries there are */
export async function rebuildIndex(): Promise<number> {
  const types = await db.select().from(contentTypes);
  const fields = new Map(types.map((type) => [type.id, type.fields]));
  const rows = await db.select().from(entries);
  for (const row of rows) {
    await runBatch(indexStatements(fields.get(row.typeId) ?? [], row.id, row.draftData ?? row.data));
  }
  return rows.length;
}
