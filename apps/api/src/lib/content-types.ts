// Content types: their definition, the changes to their fields and what those do to stored entries

import { randomUUID } from 'crypto';
import { isDeepStrictEqual } from 'util';
import { asc, count, eq } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import {
  CONTAINER_TYPES, contentTypeInputSchema, convertValue, fieldsSchema, isEmptyValue, isReservedAddress,
  type ContentType, type ContentTypeInput, type FieldDefinition,
} from '@pagepress/types';
import { db } from './db.js';
import { contentTypes, entries, entryRevisions, type ContentTypeRow } from './schema.js';
import { AppError, badRequest, conflict, forbidden, notFound } from './errors.js';
import { indexStatements } from './entry-index.js';
import { loadAddressRows, planAddresses, runBatch, syncAddresses, baseOfType } from './page-paths.js';
import { getSettings } from './settings-service.js';

export const toContentType = (row: ContentTypeRow): ContentType => ({
  id: row.id, slug: row.slug, name: row.name, icon: row.icon, fields: row.fields, settings: row.settings, source: row.source,
});

export async function listTypes(): Promise<ContentType[]> {
  return (await db.select().from(contentTypes).orderBy(asc(contentTypes.name))).map(toContentType);
}

export async function typeSlugs(): Promise<string[]> {
  return (await db.select({ slug: contentTypes.slug }).from(contentTypes)).map((row) => row.slug);
}

export async function getType(slug: string): Promise<ContentType> {
  const [row] = await db.select().from(contentTypes).where(eq(contentTypes.slug, slug));
  if (!row) throw notFound('Content type not found');
  return toContentType(row);
}

export async function getTypeById(id: string): Promise<ContentType> {
  const [row] = await db.select().from(contentTypes).where(eq(contentTypes.id, id));
  if (!row) throw notFound('Content type not found');
  return toContentType(row);
}

/** A type without public addresses or with a free base. Addresses of the server are refused */
async function assertBase(type: Pick<ContentType, 'id' | 'slug' | 'settings'>): Promise<void> {
  const { blogBasePath } = await getSettings();
  const base = baseOfType(type, blogBasePath);
  if (!base) return;
  if (isReservedAddress(base)) throw badRequest(`The address ${base} is reserved by PagePress. Choose another one`);
  for (const other of await listTypes()) {
    if (other.id !== type.id && baseOfType(other, blogBasePath) === base) {
      throw conflict(`The address ${base} is already used by the type "${other.name}"`);
    }
  }
}

/** Would clash with a route, or with the kinds of things that are not content types */
const RESERVED_SLUGS = ['page', 'template', 'global', 'import', 'taxonomies', 'entry'];

export async function createType(input: ContentTypeInput, source = 'user'): Promise<ContentType> {
  const data = contentTypeInputSchema.parse(input);
  if (RESERVED_SLUGS.includes(data.slug)) throw badRequest(`"${data.slug}" is reserved. Choose another name`);
  const [taken] = await db.select({ id: contentTypes.id }).from(contentTypes).where(eq(contentTypes.slug, data.slug));
  if (taken) throw conflict(`There is already a content type "${data.slug}"`);
  const id = randomUUID();
  await assertBase({ id, slug: data.slug, settings: data.settings });
  const now = new Date();
  await db.insert(contentTypes).values({ id, ...data, source, createdAt: now, updatedAt: now });
  return { id, ...data, source };
}

// ─── Changing fields ───────────────────────────────────────────────────

export interface FieldChange {
  key: string;
  label: string;
  /** How many entries have a value */
  entries: number;
}

export interface ChangePreview {
  removed: FieldChange[];
  renamed: Array<FieldChange & { from: string }>;
  converted: Array<FieldChange & { from: string; to: string; failed: number; samples: string[] }>;
}

type Data = Record<string, unknown>;

const isObject = (value: unknown): value is Data => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The data of an entry with the new fields. Renamed keys keep their value, values of another type are
 * converted, and what belongs to a removed field stays where it is. `failed` gets every value that
 * cannot be converted
 */
export function migrateValues(
  before: FieldDefinition[],
  after: FieldDefinition[],
  data: Data,
  failed: (field: FieldDefinition, value: unknown) => void = () => undefined,
): Data {
  const result: Data = { ...data };
  const moved: Array<[string, unknown]> = [];
  for (const field of after) {
    const old = before.find((candidate) => candidate.id === field.id);
    if (!old) continue;
    let value = data[old.key];
    if (old.type !== field.type || (field.type === 'select' && old.multiple !== field.multiple)
      || (field.type === 'relation' && old.target !== field.target)) {
      const converted = old.type === 'relation' && field.type === 'relation' && old.target !== field.target
        ? { ok: isEmptyValue(value) }
        : convertValue(value, old, field);
      if (!converted.ok) {
        failed(field, value);
        continue;
      }
      value = converted.value;
    } else if (CONTAINER_TYPES.includes(field.type)) {
      const inner = (item: unknown) => (isObject(item) ? migrateValues(old.fields ?? [], field.fields ?? [], item, (_f, v) => failed(field, v)) : item);
      value = Array.isArray(value) ? value.map(inner) : inner(value);
    }
    if (old.key !== field.key) delete result[old.key];
    moved.push([field.key, value]);
  }
  for (const [key, value] of moved) {
    if (value === undefined) delete result[key];
    else result[key] = value;
  }
  return result;
}

async function entriesOfType(typeId: string) {
  return db.select().from(entries).where(eq(entries.typeId, typeId));
}

const filled = (value: unknown) => !isEmptyValue(value);

/** What a change of the fields would do to the stored entries */
export async function previewChange(type: ContentType, fields: FieldDefinition[]): Promise<ChangePreview> {
  const rows = await entriesOfType(type.id);
  const datas = rows.map((row) => row.draftData ?? row.data);
  const all = rows.flatMap((row) => [row.data, ...(row.draftData ? [row.draftData] : [])]);
  const used = (key: string) => datas.filter((data) => filled(data[key])).length;
  const preview: ChangePreview = { removed: [], renamed: [], converted: [] };

  const failures = new Map<string, unknown[]>();
  for (const data of all) {
    migrateValues(type.fields, fields, data, (field, value) => failures.set(field.id, [...(failures.get(field.id) ?? []), value]));
  }
  for (const old of type.fields) {
    const next = fields.find((field) => field.id === old.id);
    const base = { key: next?.key ?? old.key, label: next?.label ?? old.label, entries: used(old.key) };
    if (!next) {
      preview.removed.push(base);
      continue;
    }
    if (next.key !== old.key) preview.renamed.push({ ...base, from: old.key });
    const failed = failures.get(old.id) ?? [];
    if (next.type !== old.type || failed.length > 0) {
      preview.converted.push({
        ...base, from: old.type, to: next.type, failed: failed.length,
        samples: failed.slice(0, 3).map((value) => JSON.stringify(value).slice(0, 80)),
      });
    }
  }
  return preview;
}

function assertLockedKept(before: FieldDefinition[], after: FieldDefinition[]): void {
  for (const field of before.filter((one) => one.locked)) {
    const next = after.find((one) => one.id === field.id);
    if (!next || next.key !== field.key || next.type !== field.type || !next.locked) {
      throw forbidden(`The field "${field.label}" belongs to a plugin and cannot be removed or changed`);
    }
  }
  if (after.some((field) => field.locked && !before.some((old) => old.id === field.id && old.locked))) {
    throw badRequest('Only plugins can lock fields');
  }
}

/** Write the new definition and bring the data of all entries in line, in one batch */
async function applyFields(type: ContentType, next: ContentType): Promise<void> {
  const statements: BatchItem<'sqlite'>[] = [
    db.update(contentTypes).set({ name: next.name, icon: next.icon, fields: next.fields, settings: next.settings, updatedAt: new Date() })
      .where(eq(contentTypes.id, type.id)),
  ];
  if (!isDeepStrictEqual(type.fields, next.fields)) {
    for (const row of await entriesOfType(type.id)) {
      const data = migrateValues(type.fields, next.fields, row.data);
      const draftData = row.draftData && migrateValues(type.fields, next.fields, row.draftData);
      statements.push(db.update(entries).set({ data, draftData }).where(eq(entries.id, row.id)));
      statements.push(...indexStatements(next.fields, row.id, draftData ?? data));
      const revisions = await db.select({ id: entryRevisions.id, data: entryRevisions.data }).from(entryRevisions)
        .where(eq(entryRevisions.pageId, row.id));
      for (const revision of revisions) {
        const migrated = migrateValues(type.fields, next.fields, revision.data);
        if (!isDeepStrictEqual(migrated, revision.data)) {
          statements.push(db.update(entryRevisions).set({ data: migrated }).where(eq(entryRevisions.id, revision.id)));
        }
      }
    }
  }
  await runBatch(statements);
}

export interface TypeUpdate {
  name?: string;
  icon?: string;
  fields?: FieldDefinition[];
  settings?: ContentType['settings'];
}

/** Change a type. Removing fields needs `confirmRemove`, and values that cannot be converted stop the change */
export async function updateType(slug: string, update: TypeUpdate, options: { confirmRemove?: boolean; byPlugin?: boolean } = {}): Promise<ContentType> {
  const type = await getType(slug);
  const next: ContentType = {
    ...type,
    name: update.name ?? type.name,
    icon: update.icon ?? type.icon,
    fields: update.fields ? fieldsSchema.parse(update.fields) : type.fields,
    settings: update.settings ?? type.settings,
  };
  if (!options.byPlugin) assertLockedKept(type.fields, next.fields);
  // The body of the builder is what posts are made of
  if (type.slug === 'post' && !next.settings.builder) throw badRequest('Posts are edited in the builder');

  if (update.fields) {
    const preview = await previewChange(type, next.fields);
    if (preview.converted.some((change) => change.failed > 0)) {
      throw new AppError(409, 'CONFLICT', 'Some values cannot be converted. Change them first', { preview });
    }
    if (preview.removed.length > 0 && !options.confirmRemove && !options.byPlugin) {
      throw new AppError(409, 'CONFLICT', 'Confirm that the fields are removed', { preview });
    }
  }

  await assertBase(next);
  // Throws before anything changes if the new addresses would clash
  if (!isDeepStrictEqual(type.settings, next.settings)) {
    const { blogBasePath } = await getSettings();
    const rows = await loadAddressRows(blogBasePath);
    const ids = new Set((await entriesOfType(type.id)).map((row) => row.id));
    const base = baseOfType(next, blogBasePath);
    await planAddresses(rows.map((row) => (ids.has(row.id) ? { ...row, base } : row)));
  }
  await applyFields(type, next);
  await syncAddresses();
  return next;
}

/** Remove the data of fields that no longer exist, at the top level and inside groups and repeaters */
export function cleanValues(fields: FieldDefinition[], data: Data): Data {
  return Object.fromEntries(fields.flatMap((field) => {
    const value = data[field.key];
    if (value === undefined) return [];
    if (!CONTAINER_TYPES.includes(field.type)) return [[field.key, value]];
    const inner = (item: unknown) => (isObject(item) ? cleanValues(field.fields ?? [], item) : item);
    return [[field.key, Array.isArray(value) ? value.map(inner) : inner(value)]];
  }));
}

/** Delete the kept data of removed fields for good. Returns how many entries were changed */
export async function cleanType(slug: string): Promise<number> {
  const type = await getType(slug);
  const statements: BatchItem<'sqlite'>[] = [];
  let changed = 0;
  for (const row of await entriesOfType(type.id)) {
    const data = cleanValues(type.fields, row.data);
    const draftData = row.draftData && cleanValues(type.fields, row.draftData);
    if (!isDeepStrictEqual(data, row.data) || !isDeepStrictEqual(draftData, row.draftData)) {
      changed++;
      statements.push(db.update(entries).set({ data, draftData }).where(eq(entries.id, row.id)));
    }
    const revisions = await db.select({ id: entryRevisions.id, data: entryRevisions.data }).from(entryRevisions)
      .where(eq(entryRevisions.pageId, row.id));
    for (const revision of revisions) {
      statements.push(db.update(entryRevisions).set({ data: cleanValues(type.fields, revision.data) }).where(eq(entryRevisions.id, revision.id)));
    }
  }
  if (statements.length > 0) await runBatch(statements);
  return changed;
}

export async function deleteType(slug: string): Promise<void> {
  const type = await getType(slug);
  if (type.source !== 'user') throw forbidden('This type belongs to PagePress or a plugin and cannot be deleted');
  const [used] = await db.select({ n: count() }).from(entries).where(eq(entries.typeId, type.id));
  if (used!.n > 0) throw conflict(`The type still has ${used!.n} entries, also in the trash. Delete them first`);
  await db.delete(contentTypes).where(eq(contentTypes.id, type.id));
}

/**
 * A type that a plugin defines in code. Its fields are locked; fields that users added are kept.
 * Called at every start, so it changes nothing the second time
 */
export async function definePluginType(pluginId: string, input: ContentTypeInput): Promise<ContentType> {
  const data = contentTypeInputSchema.parse(input);
  const own = data.fields.map((field) => ({ ...field, id: `${pluginId}.${field.key}`, locked: true }));
  const [row] = await db.select().from(contentTypes).where(eq(contentTypes.slug, data.slug));
  if (!row) return createType({ ...data, fields: own }, pluginId);
  if (row.source !== pluginId) throw conflict(`The content type "${data.slug}" already exists and belongs to ${row.source}`);

  const added = row.fields.filter((field) => !field.locked);
  const clash = added.find((field) => own.some((one) => one.key === field.key));
  if (clash) throw conflict(`The plugin adds the field "${clash.key}", which was already added by hand`);
  const fields = [...own, ...added];
  if (isDeepStrictEqual(fields, row.fields)) return toContentType(row);
  // What a plugin no longer has is removed from the definition only, the data stays
  return updateType(data.slug, { fields }, { byPlugin: true });
}
