// What a plugin may do with the entries of its own content types, and the templates it brings. The
// entries go through lib/entries.ts, so drafts, addresses, revisions and hooks work as in the admin

import { randomUUID } from 'crypto';
import { isDeepStrictEqual } from 'util';
import { and, asc, count, desc, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { SafeUser, ContentType } from '@pagepress/types';
import type { PluginEntry, PluginEntryInput, PluginEntryQuery, PluginPage, PluginTemplate } from '@pagepress/plugin-sdk';
import { db } from '../db.js';
import { entries, entryTerms, pages, taxonomies, terms, users, type Entry } from '../schema.js';
import { getType, getTypeById } from '../content-types.js';
import { createEntry, getEntry, parseData, publishEntry, unpublishEntry, updateEntry } from '../entries.js';
import type { PageActor } from '../page-service.js';
import { generateSlug } from '../slug.js';
import { syncAddresses } from '../page-paths.js';
import { languageSql } from '../query-entries.js';
import { getSettings } from '../settings-service.js';
import { isReservedAddress, languageOf } from '@pagepress/types';
import { badRequest, forbidden, notFound } from '../errors.js';

/** The user of the request, as the document functions want it. Without permissions they may add no code */
const actorOf = (user: SafeUser) => ({ ...user, permissions: (user as Partial<PageActor>).permissions ?? [] }) as unknown as PageActor;

/** Plugins reach only the types they define */
async function ownType(pluginId: string, slug: string): Promise<ContentType> {
  const type = await getType(slug);
  if (type.source !== pluginId) throw forbidden(`The content type "${slug}" does not belong to this plugin`);
  return type;
}

async function termsOf(ids: string[]): Promise<Map<string, PluginEntry['terms']>> {
  const found = new Map<string, PluginEntry['terms']>();
  if (ids.length === 0) return found;
  const rows = await db.select({ entryId: entryTerms.entryId, id: terms.id, name: terms.name, slug: terms.slug })
    .from(entryTerms).innerJoin(terms, eq(terms.id, entryTerms.termId))
    .where(inArray(entryTerms.entryId, ids)).orderBy(asc(terms.name));
  for (const { entryId, ...term } of rows) found.set(entryId, [...(found.get(entryId) ?? []), term]);
  return found;
}

function shown(row: Entry, type: string, terms: PluginEntry['terms'], drafts: boolean): PluginEntry {
  return {
    id: row.id, type, title: row.title, slug: row.slug, path: row.path, published: row.published,
    hasDraft: row.draftData !== null || row.draftJson !== null,
    trashed: row.deletedAt !== null,
    data: (drafts && row.draftData) || row.data,
    terms,
    sharedId: row.translationGroup ?? row.id,
  };
}

export async function findEntries(pluginId: string, query: PluginEntryQuery): Promise<{ items: PluginEntry[]; total: number }> {
  const type = await ownType(pluginId, query.type);
  const conditions: SQL[] = [eq(entries.typeId, type.id), isNull(entries.deletedAt)];
  // Public lists of plugins never hold protected entries
  if (!query.drafts) conditions.push(eq(entries.published, true), isNull(entries.access));
  // One language. Entries that are asked for by ID are found in any
  if (!query.ids) {
    const settings = await getSettings();
    const locale = query.lang && query.lang !== settings.language ? query.lang : '';
    conditions.push(languageSql(entries, languageOf(settings, locale)));
  }
  if (query.ids) conditions.push(query.ids.length ? inArray(entries.id, query.ids) : sql`0`);
  if (query.search) conditions.push(sql`${entries.title} LIKE ${`%${query.search.replace(/[\\%_]/g, '\\$&')}%`} ESCAPE '\\'`);
  if (query.terms?.length) {
    conditions.push(inArray(entries.id, db.select({ id: entryTerms.entryId }).from(entryTerms)
      .innerJoin(terms, eq(terms.id, entryTerms.termId))
      .where(or(inArray(terms.id, query.terms), inArray(terms.slug, query.terms)))));
  }
  if (query.sameTermsAs) {
    conditions.push(sql`${entries.id} <> ${query.sameTermsAs}`);
    conditions.push(inArray(entries.id, db.select({ id: entryTerms.entryId }).from(entryTerms)
      .where(inArray(entryTerms.termId, db.select({ id: entryTerms.termId }).from(entryTerms).where(eq(entryTerms.entryId, query.sameTermsAs))))));
  }
  const where = and(...conditions);
  const [{ total } = { total: 0 }] = await db.select({ total: count() }).from(entries).where(where);
  const rows = await db.select().from(entries).where(where).orderBy(desc(entries.createdAt), asc(entries.id))
    .limit(query.limit ?? 100_000).offset(query.offset ?? 0);
  // Many IDs do not fit into one query
  const assigned = new Map<string, PluginEntry['terms']>();
  for (let start = 0; start < rows.length; start += 500) {
    for (const [id, list] of await termsOf(rows.slice(start, start + 500).map((row) => row.id))) assigned.set(id, list);
  }
  return { items: rows.map((row) => shown(row, type.slug, assigned.get(row.id) ?? [], !!query.drafts)), total };
}

export async function getPluginEntry(pluginId: string, id: string): Promise<PluginEntry | null> {
  const [row] = await db.select().from(entries).where(eq(entries.id, id));
  if (!row) return null;
  const type = await getTypeById(row.typeId);
  if (type.source !== pluginId) return null;
  return shown(row, type.slug, (await termsOf([id])).get(id) ?? [], true);
}

export async function defineTaxonomy(slug: string, name: string): Promise<void> {
  if (!/^[a-z][a-z0-9-]{0,39}$/.test(slug)) throw badRequest(`"${slug}" is not a name for a taxonomy`);
  await db.insert(taxonomies).values({ id: randomUUID(), slug, name }).onConflictDoNothing();
}

/** The IDs of the categories with these names, which are made when missing */
async function termIds(type: ContentType, wanted: NonNullable<PluginEntryInput['terms']>): Promise<string[]> {
  if (!type.settings.taxonomies.includes(wanted.taxonomy)) throw badRequest(`The type has no taxonomy "${wanted.taxonomy}"`);
  const [taxonomy] = await db.select().from(taxonomies).where(eq(taxonomies.slug, wanted.taxonomy));
  if (!taxonomy) throw notFound('Taxonomy not found');
  const ids: string[] = [];
  for (const name of wanted.names.map((one) => one.trim()).filter(Boolean)) {
    const slug = generateSlug(name) || encodeURIComponent(name).toLowerCase().replace(/%/g, '');
    const [found] = await db.select({ id: terms.id }).from(terms)
      .where(and(eq(terms.taxonomyId, taxonomy.id), eq(terms.slug, slug)));
    const id = found?.id ?? randomUUID();
    if (!found) await db.insert(terms).values({ id, taxonomyId: taxonomy.id, name: name.slice(0, 100), slug });
    ids.push(id);
  }
  return [...new Set(ids)];
}

export async function cleanData(pluginId: string, type: string, data: Record<string, unknown>): Promise<Record<string, unknown>> {
  return parseData((await ownType(pluginId, type)).fields, data, {}, true);
}

export async function createPluginEntry(
  pluginId: string, user: SafeUser, typeSlug: string, input: PluginEntryInput & { title: string },
): Promise<PluginEntry> {
  const type = await ownType(pluginId, typeSlug);
  let slug = input.slug && (generateSlug(input.slug) || undefined);
  if (slug) {
    const base = slug;
    for (let n = 2; (await db.select({ id: entries.id }).from(entries)
      .where(and(eq(entries.typeId, type.id), eq(entries.slug, slug!)))).length > 0; n++) slug = `${base}-${n}`;
  }
  const entry = await createEntry(actorOf(user), type, {
    title: input.title.slice(0, 255), slug, data: input.data, published: input.published,
    ...(input.terms && { termIds: await termIds(type, input.terms) }),
  });
  return (await getPluginEntry(pluginId, entry.id))!;
}

export async function updatePluginEntry(pluginId: string, user: SafeUser, id: string, input: PluginEntryInput): Promise<PluginEntry> {
  const before = await getPluginEntry(pluginId, id);
  if (!before || before.trashed) throw notFound('Entry not found');
  let entry = await getEntry(id);
  const type = entry.typeInfo;

  const data = input.data && { ...(entry.draftData ?? entry.data), ...input.data };
  const ids = input.terms && await termIds(type, input.terms);
  const changedData = data && !isDeepStrictEqual(parseData(type.fields, data, entry.draftData ?? entry.data, true), entry.draftData ?? entry.data);
  const changedTitle = input.title !== undefined && input.title !== entry.title;
  const changedTerms = ids && !isDeepStrictEqual([...ids].sort(), before.terms.map((term) => term.id).sort());

  if (changedData || changedTitle || changedTerms) {
    // Categories of other taxonomies stay
    const kept = changedTerms
      ? (await db.select({ id: terms.id }).from(entryTerms)
        .innerJoin(terms, eq(terms.id, entryTerms.termId))
        .innerJoin(taxonomies, eq(taxonomies.id, terms.taxonomyId))
        .where(and(eq(entryTerms.entryId, id), sql`${taxonomies.slug} <> ${input.terms!.taxonomy}`))).map((row) => row.id)
      : [];
    entry = await updateEntry(actorOf(user), entry, {
      ...(changedTitle && { title: input.title!.slice(0, 255) }),
      ...(changedData && { data, baseVersion: entry.version }),
      ...(changedTerms && { termIds: [...kept, ...ids!] }),
    });
  }

  const publish = input.published ?? before.published;
  if (publish) {
    // What somebody else left unpublished stays a draft
    if (!entry.published || (changedData && !before.hasDraft)) await publishEntry(actorOf(user), entry, undefined);
  } else if (entry.published) {
    await unpublishEntry(entry, { user });
  }
  return (await getPluginEntry(pluginId, id))!;
}

/**
 * A published template of a plugin. Its address name says which one it is, so that it is made once;
 * afterwards it belongs to the user
 */
export async function ensureTemplate(pluginId: string, template: PluginTemplate): Promise<void> {
  const slug = `plugin-${pluginId}-${template.key}`;
  const [found] = await db.select({ id: pages.id }).from(pages).where(eq(pages.slug, slug));
  if (found) return;
  const [owner] = await db.select({ id: users.id }).from(users).where(eq(users.role, 'super_admin')).limit(1);
  if (!owner) return;
  const now = new Date();
  await db.insert(pages).values({
    id: randomUUID(), title: template.title, slug, type: 'template', templateType: template.kind,
    conditions: { include: [{ kind: 'type', type: template.type }], exclude: [] },
    contentJson: template.contentJson, published: true, publishedAt: now, authorId: owner.id, createdAt: now, updatedAt: now,
  });
}

/** A published page a plugin needs. A page with the address name is left as it is, also in the trash */
export async function ensurePage(pluginId: string, page: PluginPage): Promise<void> {
  if (generateSlug(page.slug) !== page.slug || isReservedAddress(`/${page.slug}`)) {
    throw badRequest(`"${page.slug}" is not an address name for a page of the plugin "${pluginId}"`);
  }
  const [found] = await db.select({ id: pages.id }).from(pages).where(eq(pages.slug, page.slug));
  if (found) return;
  const [owner] = await db.select({ id: users.id }).from(users).where(eq(users.role, 'super_admin')).limit(1);
  if (!owner) return;
  const now = new Date();
  await db.insert(pages).values({
    id: randomUUID(), title: page.title, slug: page.slug, type: 'page', contentJson: page.contentJson,
    published: true, publishedAt: now, authorId: owner.id, createdAt: now, updatedAt: now,
  });
  await syncAddresses();
}
