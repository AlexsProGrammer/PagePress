// Importing a site file: a report first, then the import. Every item gets its new ID, every reference
// follows, and everything is checked with the same rules as in the builder before anything is written.
// All rows are written in one batch, so an import happens completely or not at all

import { randomUUID } from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';
import { isDeepStrictEqual } from 'util';
import { z } from 'zod';
import { eq, isNull } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import {
  accessSchema, CLASS_NAME_PATTERN, contentPermission, contentTypeInputSchema, isReservedAddress, menuSaveSchema,
  STYLE_CLASS_CATEGORIES, styleBagSchema, TEMPLATE_KINDS, templateConditionsSchema, themeUpdateSchema, TRANSFER_PARTS,
  updateSettingsSchema, type ConflictChoice, type ContentType, type ContentTypeSettings, type FieldDefinition,
  type Permission, type SafeUser, type SiteFile, type TransferItem, type TransferReport, type TransferResult, type TransferStatus,
} from '@pagepress/types';
import { db, getPrivateUploadsDir, getUploadsDir } from '../db.js';
import {
  contentTypes, entries, entryRevisions, entryTerms, globalElements, importRefs, media, menuItems, menus, pageRevisions,
  pages, pageSettings, redirects, sectionTemplates, siteSettings, styleClasses, taxonomies, terms,
} from '../schema.js';
import { assertValidTree, assertElementTree } from '../content-tree.js';
import { guardContent } from '../code-guard.js';
import { parseData } from '../entries.js';
import { indexStatements } from '../entry-index.js';
import { baseOfType, loadAddressRows, planAddresses, runBatch, type AddressRow } from '../page-paths.js';
import { getSettings, clearSettingsCache } from '../settings-service.js';
import { updateStoredTheme } from '../theme-service.js';
import { refreshMediaCache } from '../media-library.js';
import { newBaseName, removeFiles, storeUpload } from '../media-files.js';
import { detectFileType } from '../file-type.js';
import { isValidSlug } from '../slug.js';
import { hooks } from '../hooks.js';
import { pageSettingsUpdateSchema } from '../../routes/theme.js';
import type { Actor } from '../permissions.js';
import { AppError } from '../errors.js';
import { mediaKindOf } from '@pagepress/types';
import { collectSite, movableSettings } from './export.js';
import { isRemappable, remap, type Mapping } from './remap.js';
import type { SiteArchive } from './archive.js';

export type Importer = Actor & SafeUser;

export interface ImportOptions {
  /** What to do with items that exist and differ */
  conflicts?: ConflictChoice;
  choices?: Record<string, ConflictChoice>;
}

const KINDS = { media: 'media', classes: 'class', globals: 'global', sections: 'section', types: 'type', taxonomies: 'taxonomy', entries: 'entry', pages: 'page', menus: 'menu' } as const;
type Collection = keyof typeof KINDS;
interface Item { id: string }

const lower = (text: string) => text.trim().toLowerCase();

/** What makes two things "the same" when they do not come from each other */
const naturalKey: Record<Collection, (item: never) => string> = {
  media: (item: SiteFile['media'][number]) => lower(item.originalName),
  classes: (item: SiteFile['classes'][number]) => item.name,
  globals: (item: SiteFile['globals'][number]) => lower(item.title),
  sections: (item: SiteFile['sections'][number]) => lower(item.name),
  types: (item: SiteFile['types'][number]) => item.slug,
  taxonomies: (item: SiteFile['taxonomies'][number]) => item.slug,
  entries: (item: SiteFile['entries'][number]) => `${item.type}/${item.locale}/${item.slug}`,
  pages: (item: SiteFile['pages'][number]) => `${item.type}/${item.locale}/${item.slug}`,
  menus: (item: SiteFile['menus'][number]) => lower(item.name),
};

interface Planned {
  report: TransferItem;
  collection: Collection;
  item: Item & Record<string, unknown>;
  /** The ID here: of what is matched, or the new one */
  localId: string;
  exists: boolean;
  action: 'create' | 'replace' | 'skip';
}

interface Plan {
  list: Planned[];
  mapping: Mapping;
  local: SiteFile;
  notes: string[];
}

const title = (item: Record<string, unknown>) => String(item.title ?? item.name ?? item.originalName ?? item.id);

/** The base name of a stored file */
const base = (filename: string) => filename.slice(0, filename.lastIndexOf('.'));

async function match(archive: SiteArchive, options: ImportOptions): Promise<Plan> {
  const { site } = archive;
  const local = await collectSite(new Set(TRANSFER_PARTS));
  const refs = new Map((await db.select().from(importRefs).where(eq(importRefs.source, site.source)))
    .map((ref) => [`${ref.kind}:${ref.externalId}`, ref.localId]));
  const mapping: Mapping = { ids: new Map(), files: new Map() };
  const list: Planned[] = [];
  const sameSite = local.source === site.source;

  for (const collection of Object.keys(KINDS) as Collection[]) {
    const kind = KINDS[collection];
    const here = local[collection] as unknown as Array<Item & Record<string, unknown>>;
    const byId = new Map(here.map((item) => [item.id, item]));
    const byKey = new Map(here.map((item) => [naturalKey[collection](item as never), item]));
    const taken = new Set<string>();
    for (const item of site[collection] as unknown as Array<Item & Record<string, unknown>>) {
      const ref = refs.get(`${kind}:${item.id}`);
      let found = (ref ? byId.get(ref) : undefined) ?? (sameSite ? byId.get(item.id) : undefined);
      let origin = !!found;
      found ??= byKey.get(naturalKey[collection](item as never));
      // Two items of the file cannot both be the same one here
      if (found && taken.has(found.id)) { found = undefined; origin = false; }
      if (found) taken.add(found.id);
      const localId = found?.id ?? randomUUID();
      if (isRemappable(item.id)) mapping.ids.set(item.id, localId);
      list.push({
        report: { key: `${kind}:${item.id}`, kind, title: title(item), status: found ? (origin ? 'changed' : 'conflict') : 'new' },
        collection, item, localId, exists: !!found, action: found ? 'skip' : 'create',
      });
      if (collection === 'media' && found) mapping.files.set(base(String(item.filename)), base(String(found.filename)));
    }
  }
  // Terms belong to their taxonomy, and are matched by their slug
  for (const taxonomy of site.taxonomies) {
    const here = local.taxonomies.find((one) => one.id === mapping.ids.get(taxonomy.id) || one.slug === taxonomy.slug);
    for (const term of taxonomy.terms) {
      if (isRemappable(term.id)) mapping.ids.set(term.id, here?.terms.find((one) => one.slug === term.slug && one.locale === term.locale)?.id ?? randomUUID());
    }
  }
  // New media get their names now, so that the content can be checked with its final addresses
  for (const planned of list.filter((one) => one.collection === 'media' && !one.exists)) {
    mapping.files.set(base(String(planned.item.filename)), newBaseName());
  }

  for (const planned of list.filter((one) => one.exists)) {
    const here = (local[planned.collection] as unknown as Array<Item & Record<string, unknown>>).find((one) => one.id === planned.localId)!;
    const theirs = remap(planned.item, mapping);
    const same = planned.collection === 'media'
      ? theirs.title === here.title && theirs.altText === here.altText
      : planned.collection === 'taxonomies'
        ? (theirs.terms as Array<{ slug: string }>).every((term) => (here.terms as Array<{ slug: string; locale: string }>).some((one) => one.slug === term.slug && one.locale === (term as { locale?: string }).locale))
        : isDeepStrictEqual(clean({ ...theirs, id: here.id }), clean(here));
    if (same) planned.report.status = 'unchanged';
    else {
      const choice = options.choices?.[planned.report.key] ?? options.conflicts ?? 'skip';
      // Types and taxonomies exist once per slug, so there is no second copy of them
      const both = choice === 'both' && planned.collection !== 'types' && planned.collection !== 'taxonomies';
      planned.action = both ? 'create' : choice === 'replace' ? 'replace' : 'skip';
      if (both) {
        planned.localId = randomUUID();
        planned.exists = false;
        if (isRemappable(planned.item.id)) mapping.ids.set(planned.item.id, planned.localId);
        if (planned.collection === 'media') mapping.files.set(base(String(planned.item.filename)), newBaseName());
      }
    }
  }

  const notes = ['Custom scripts, fonts, users, members, orders, form messages, API keys and webhooks are not part of a site file.'];
  const outside = /"(webhookUrl|emailTo)":"[^"]+/.test(JSON.stringify([site.pages, site.entries, site.globals, site.sections]));
  if (outside) notes.push('Some forms send their messages to an address or a webhook that the file names. Check them after the import.');
  return { list, mapping, local, notes };
}

/** JSON round trip, so that `undefined` and missing are the same */
const clean = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown;

// ─── Permissions and checks ────────────────────────────────────────────

function needs(planned: Planned, newTypes: ReadonlySet<string>): Permission[] {
  const replace = planned.action === 'replace';
  const item = planned.item as Record<string, unknown>;
  switch (planned.collection) {
    case 'media': return [replace ? 'media.update' : 'media.create'];
    case 'classes': return ['theme.update'];
    case 'globals':
    case 'sections': return [replace ? 'templates.update' : 'templates.create'];
    case 'types':
    case 'taxonomies': return ['types.manage'];
    case 'menus': return ['menus.update'];
    case 'entries': {
      const type = String(item.type);
      // The permissions of a type that the import makes do not exist yet
      if (newTypes.has(type)) return ['types.manage'];
      return [contentPermission(type, replace ? 'update' : 'create'), ...(item.published || replace ? [contentPermission(type, 'publish')] : [])] as Permission[];
    }
    case 'pages': {
      const area = item.type === 'template' ? 'templates' : 'pages';
      const change = `${area}.${replace ? 'update' : 'create'}` as Permission;
      return item.published || item.isHomepage || replace ? [change, 'pages.publish'] : [change];
    }
  }
}

/** The item as it is written, after its references were changed. Throws what is wrong with it */
function check(actor: Importer, planned: Planned, data: Record<string, unknown>, types: Map<string, ContentType>, here?: Record<string, unknown>): Record<string, unknown> {
  const tree = (after: unknown, before: unknown) => {
    if (after === null || after === undefined) return null;
    assertValidTree(after);
    return guardContent(actor, before ?? null, after as Record<string, unknown>);
  };
  const settings = (value: unknown) => {
    if (!value) return null;
    const parsed = pageSettingsUpdateSchema.parse(value);
    // Code of the head and body of a page is code like any other
    // Without code.write, the code of the file is left out, and what is here already stays
    if (!actor.permissions.includes('code.write')) {
      parsed.customCode = (here?.settings as { customCode?: typeof parsed.customCode } | null | undefined)?.customCode;
    }
    return parsed;
  };
  const access = (value: unknown) => (value ? accessSchema.parse(value) : null);
  const slug = (value: unknown) => {
    if (!isValidSlug(String(value))) throw new Error('The address name is not valid');
    return String(value);
  };

  switch (planned.collection) {
    case 'classes': {
      if (!CLASS_NAME_PATTERN.test(String(data.name))) throw new Error('The class name is not valid');
      const category = (STYLE_CLASS_CATEGORIES as readonly string[]).includes(String(data.category)) ? data.category : 'custom';
      return { ...data, category, styling: styleBagSchema.parse(data.styling) };
    }
    case 'globals':
      return { ...data, contentJson: tree(data.contentJson, here?.contentJson), draftJson: tree(data.draftJson, here?.draftJson ?? here?.contentJson) };
    case 'sections': {
      assertElementTree(data.contentJson);
      return { ...data, contentJson: guardContent(actor, here?.contentJson ?? null, data.contentJson as Record<string, unknown>) };
    }
    case 'types': {
      const input = Object.fromEntries(Object.entries(data).filter(([key]) => key !== 'id'));
      const parsed = contentTypeInputSchema.parse(input);
      const base = baseOfType(parsed as ContentType, '/blog');
      if (base && isReservedAddress(base)) throw new Error(`The address ${base} is reserved`);
      return { ...parsed };
    }
    case 'entries': {
      const type = types.get(String(data.type));
      if (!type) throw new Error(`The content type "${String(data.type)}" does not exist and is not in the file`);
      return {
        ...data,
        slug: slug(data.slug),
        data: parseData(type.fields, data.data, {}, !data.published),
        draftData: data.draftData ? parseData(type.fields, data.draftData, {}, true) : null,
        contentJson: type.settings.builder ? tree(data.contentJson, here?.contentJson) : null,
        draftJson: type.settings.builder ? tree(data.draftJson, here?.draftJson ?? here?.contentJson) : null,
        settings: settings(data.settings),
        access: access(data.access),
      };
    }
    case 'pages': {
      const templateType = data.type === 'template' ? data.templateType ?? 'custom' : null;
      if (templateType && !(TEMPLATE_KINDS as readonly string[]).includes(String(templateType))) throw new Error('Unknown kind of template');
      return {
        ...data,
        slug: slug(data.slug),
        templateType,
        contentJson: tree(data.contentJson, here?.contentJson),
        draftJson: tree(data.draftJson, here?.draftJson ?? here?.contentJson),
        settings: settings(data.settings),
        access: access(data.access),
        conditions: data.conditions ? templateConditionsSchema.parse(data.conditions) : null,
      };
    }
    case 'menus': return { ...data, ...menuSaveSchema.parse({ name: data.name, items: data.items }) };
    default: return data;
  }
}

function reason(error: unknown): string {
  if (error instanceof z.ZodError) return error.issues.slice(0, 3).map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
  return error instanceof Error ? error.message : String(error);
}

interface Checked extends Planned {
  data: Record<string, unknown>;
}

async function prepare(actor: Importer, archive: SiteArchive, options: ImportOptions) {
  const plan = await match(archive, options);
  const { mediaAllowedKinds, mediaMaxUploadMb } = await getSettings();
  const rows = await db.select().from(contentTypes);
  const types = new Map<string, ContentType>(rows.map((row) => [row.slug, row as ContentType]));
  const newTypes = new Set<string>();
  const ready: Checked[] = [];

  // Types come before the entries that need them
  for (const planned of plan.list) {
    const here = (plan.local[planned.collection] as unknown as Array<Item & Record<string, unknown>>).find((one) => one.id === planned.localId);
    // A type that exists gets the fields and categories it does not have, whatever was chosen: without them,
    // values of the entries would be lost
    const addsToType = planned.collection === 'types' && planned.exists && planned.report.status !== 'unchanged';
    if (planned.action === 'skip' && !addsToType) continue;
    try {
      const missing = needs(planned, newTypes).filter((name) => !actor.permissions.includes(name));
      if (missing.length > 0) throw new Error(`Missing permission: ${missing.join(', ')}`);
      let data = check(actor, planned, remap(planned.item, plan.mapping) as Record<string, unknown>, types, here);
      if (planned.collection === 'media') {
        const file = archive.files.get(String(planned.item.filename));
        if (planned.action === 'create') {
          if (!file) throw new Error('The file is missing in the archive');
          const type = detectFileType(file.subarray(0, 64 * 1024));
          const kind = type && mediaKindOf(type.mime);
          if (!type || !kind || !mediaAllowedKinds.includes(kind)) throw new Error('This kind of file is not allowed');
          if (file.length > mediaMaxUploadMb * 1024 * 1024) throw new Error(`The file is larger than ${mediaMaxUploadMb} MB`);
        }
        data = { ...data, access: data.access ? accessSchema.parse(data.access) : null };
      }
      if (planned.collection === 'types') {
        const next = data as unknown as ContentType;
        const current = types.get(next.slug);
        if (current) data = { ...mergeType(current, next, planned.action === 'replace') };
        else newTypes.add(next.slug);
        types.set(next.slug, data as unknown as ContentType);
      }
      ready.push({ ...planned, data });
    } catch (error) {
      planned.report.status = 'blocked';
      planned.report.reason = reason(error);
      planned.action = 'skip';
    }
  }
  return { plan, ready, types, newTypes };
}

/** Never takes a field or a category away */
function mergeType(current: ContentType, next: ContentType, replace: boolean): ContentType {
  const keys = new Set(current.fields.map((field: FieldDefinition) => field.key));
  const ids = new Set(current.fields.map((field: FieldDefinition) => field.id));
  const added = next.fields.filter((field) => !keys.has(field.key) && !ids.has(field.id));
  const settings: ContentTypeSettings = {
    ...(replace ? next.settings : current.settings),
    taxonomies: [...new Set([...current.settings.taxonomies, ...next.settings.taxonomies])],
  };
  return { ...current, ...(replace && { name: next.name, icon: next.icon }), fields: [...current.fields, ...added], settings };
}

function report(plan: Plan): TransferReport {
  const items = plan.list.map((planned) => planned.report);
  const counts: Record<TransferStatus, number> = { new: 0, unchanged: 0, changed: 0, conflict: 0, blocked: 0 };
  for (const item of items) counts[item.status]++;
  return { items, counts, notes: plan.notes };
}

/** What an import would do, without doing it. Conflicts are checked as if they were replaced */
export async function analyzeSite(actor: Importer, archive: SiteArchive): Promise<TransferReport> {
  const { plan } = await prepare(actor, archive, { conflicts: 'replace' });
  return report(plan);
}

// ─── Writing ───────────────────────────────────────────────────────────

let running = false;

export async function importSite(actor: Importer, archive: SiteArchive, options: ImportOptions = {}): Promise<TransferResult> {
  if (running) throw new AppError(409, 'CONFLICT', 'An import is running. Wait until it is done');
  running = true;
  const written: string[] = [];
  try {
    return await write(actor, archive, options, written);
  } catch (error) {
    await removeFiles(written);
    throw error;
  } finally {
    running = false;
  }
}

async function write(actor: Importer, archive: SiteArchive, options: ImportOptions, written: string[]): Promise<TransferResult> {
  const { plan, ready, types } = await prepare(actor, archive, options);
  const { site } = archive;
  const { mapping, local } = plan;
  const now = new Date();
  const statements: BatchItem<'sqlite'>[] = [];
  const later: BatchItem<'sqlite'>[] = [];
  const of = (collection: Collection) => ready.filter((one) => one.collection === collection);
  const idOf = (id: string) => mapping.ids.get(id) ?? id;

  // ─── Media: the files first, so that no row points at nothing
  for (const item of of('media')) {
    const data = item.data as unknown as SiteFile['media'][number];
    if (item.action === 'replace') {
      statements.push(db.update(media).set({ title: data.title, altText: data.altText, focalPoint: data.focalPoint }).where(eq(media.id, item.localId)));
      continue;
    }
    const file = archive.files.get(String(item.item.filename))!;
    const dir = data.access ? getPrivateUploadsDir() : getUploadsDir();
    const temp = path.join(dir, `.upload-${randomUUID()}.part`);
    await fs.writeFile(temp, file);
    const stored = await storeUpload({ temp, type: detectFileType(file.subarray(0, 64 * 1024))!, base: mapping.files.get(base(String(item.item.filename)))!, dir });
    written.push(path.join(dir, stored.filename), ...stored.variants.map((variant) => path.join(dir, variant.filename)));
    statements.push(db.insert(media).values({
      id: item.localId, filename: stored.filename, originalName: data.originalName, title: data.title, altText: data.altText,
      url: `/${data.access ? 'pp-files' : 'uploads'}/${stored.filename}`, access: data.access, mimeType: stored.mimeType,
      size: stored.size, width: stored.width, height: stored.height, focalPoint: data.focalPoint, variants: stored.variants,
      uploadedBy: actor.id, createdAt: now,
    }));
  }

  // ─── Classes, global elements and sections
  const classNames = new Set(local.classes.map((one) => one.name));
  for (const item of of('classes')) {
    const data = item.data as unknown as SiteFile['classes'][number];
    const values = { label: data.label, category: data.category as 'custom', styling: data.styling };
    if (item.action === 'replace') {
      statements.push(db.update(styleClasses).set({ ...values, updatedAt: now }).where(eq(styleClasses.id, item.localId)));
    } else {
      let name = data.name;
      for (let n = 2; classNames.has(name); n++) name = `${data.name.slice(0, 58)}-${n}`;
      classNames.add(name);
      statements.push(db.insert(styleClasses).values({ id: item.localId, name, ...values, createdBy: actor.id, createdAt: now, updatedAt: now }));
    }
  }
  for (const item of of('globals')) {
    const data = item.data as unknown as SiteFile['globals'][number];
    if (item.action === 'replace') {
      statements.push(db.update(globalElements).set({ title: data.title, contentJson: data.contentJson, draftJson: data.draftJson, updatedAt: now })
        .where(eq(globalElements.id, item.localId)));
    } else {
      statements.push(db.insert(globalElements).values({ id: item.localId, locale: data.locale, translationGroup: data.translationGroup, title: data.title, contentJson: data.contentJson, draftJson: data.draftJson, createdBy: actor.id, createdAt: now, updatedAt: now }));
    }
  }
  for (const item of of('sections')) {
    const data = item.data as unknown as SiteFile['sections'][number];
    const values = { name: data.name, description: data.description, category: data.category as 'other', contentJson: data.contentJson, updatedAt: now };
    statements.push(item.action === 'replace'
      ? db.update(sectionTemplates).set(values).where(eq(sectionTemplates.id, item.localId))
      : db.insert(sectionTemplates).values({ id: item.localId, ...values, createdBy: actor.id, createdAt: now }));
  }

  // ─── Types, categories and tags
  for (const item of of('types')) {
    const data = item.data as unknown as ContentType;
    if (item.exists) {
      statements.push(db.update(contentTypes).set({ name: data.name, icon: data.icon, fields: data.fields, settings: data.settings, updatedAt: now })
        .where(eq(contentTypes.slug, data.slug)));
    } else {
      statements.push(db.insert(contentTypes).values({ id: item.localId, slug: data.slug, name: data.name, icon: data.icon, fields: data.fields, settings: data.settings, createdAt: now, updatedAt: now }));
      types.set(data.slug, { ...data, id: item.localId });
    }
  }
  const termIds = new Set((await db.select({ id: terms.id }).from(terms)).map((row) => row.id));
  if (actor.permissions.includes('types.manage')) {
    for (const taxonomy of site.taxonomies) {
      const planned = plan.list.find((one) => one.collection === 'taxonomies' && one.item.id === taxonomy.id)!;
      if (!planned.exists) statements.push(db.insert(taxonomies).values({ id: planned.localId, slug: taxonomy.slug, name: taxonomy.name }));
      for (const term of taxonomy.terms) {
        const id = idOf(term.id);
        if (termIds.has(id)) continue;
        termIds.add(id);
        statements.push(db.insert(terms).values({ id, taxonomyId: planned.localId, name: term.name, slug: term.slug, locale: term.locale, translationGroup: term.translationGroup ? idOf(term.translationGroup) : null, parentId: term.parentId ? idOf(term.parentId) : null }));
      }
    }
  }

  // ─── Pages and entries, with their addresses
  const { blogBasePath } = await getSettings();
  const addresses = new Map<string, AddressRow>((await loadAddressRows()).map((row) => [row.id, row]));
  // Each language has its own slugs
  const slugRows = [...await db.select({ id: pages.id, slug: pages.slug, locale: pages.locale }).from(pages)];
  const pageSlugs = new Set(slugRows.map((row) => `${row.locale}/${row.slug}`));
  const entrySlugs = new Set((await db.select({ typeId: entries.typeId, slug: entries.slug, locale: entries.locale }).from(entries))
    .map((row) => `${row.typeId}/${row.locale}/${row.slug}`));
  const free = (slug: string, taken: (candidate: string) => boolean) => {
    let next = slug;
    for (let n = 2; taken(next); n++) next = `${slug}-${n}`;
    return next;
  };
  const [homepage] = await db.select({ id: pages.id }).from(pages).where(eq(pages.isHomepage, true));
  let hasHomepage = !!homepage;

  const revision = (table: typeof pageRevisions, pageId: string, content: unknown, name: string) =>
    later.push(db.insert(table).values({ id: randomUUID(), pageId, contentJson: content as Record<string, unknown>, title: name, kind: 'import', createdBy: actor.id, createdAt: now }));
  const pageSettingsRow = (pageId: string, value: unknown) => {
    if (!value) return;
    const values = { settings: value as Record<string, unknown>, updatedAt: now };
    later.push(db.insert(pageSettings).values({ pageId, ...values }).onConflictDoUpdate({ target: pageSettings.pageId, set: values }));
  };

  // Parents before their children
  const pageItems = of('pages');
  const byLocalId = new Map(pageItems.map((item) => [item.localId, item]));
  const ordered: Checked[] = [];
  const placed = new Set<string>();
  const place = (item: Checked, above: Set<string>) => {
    if (placed.has(item.localId) || above.has(item.localId)) return;
    const parent = byLocalId.get(String(item.data.parentId));
    if (parent) place(parent, new Set([...above, item.localId]));
    placed.add(item.localId);
    ordered.push(item);
  };
  for (const item of pageItems) place(item, new Set());

  for (const item of ordered) {
    const data = item.data as unknown as SiteFile['pages'][number];
    const wanted = data.parentId;
    // A parent that was not imported and does not exist here is left out
    const parentId = data.type === 'page' && wanted && (addresses.has(wanted) || placed.has(wanted)) && addresses.get(wanted)?.type !== 'entry' ? wanted : null;
    const replace = item.action === 'replace';
    const slug = replace ? data.slug : free(data.slug, (candidate) => pageSlugs.has(`${data.locale}/${candidate}`));
    pageSlugs.add(`${data.locale}/${slug}`);
    const isHomepage = !replace && data.isHomepage && data.published && data.type === 'page' && !hasHomepage;
    if (isHomepage) hasHomepage = true;
    const values = {
      title: data.title, slug, locale: data.locale, translationGroup: data.translationGroup, type: data.type, templateType: data.templateType as typeof pages.$inferInsert['templateType'], parentId,
      contentJson: data.contentJson, draftJson: data.draftJson, published: data.published, access: data.access,
      conditions: data.conditions as typeof pages.$inferInsert['conditions'], updatedAt: now,
    };
    if (replace) {
      // What is replaced stays in the history
      const [before] = await db.select().from(pages).where(eq(pages.id, item.localId));
      for (const content of [before!.contentJson, before!.draftJson]) if (content) revision(pageRevisions, item.localId, content, before!.title);
      statements.push(db.update(pages).set({ ...values, slug: slugRows.some((row) => row.slug === slug && row.locale === data.locale && row.id !== item.localId) ? before!.slug : slug, version: before!.version + 1, published: before!.isHomepage || data.published })
        .where(eq(pages.id, item.localId)));
      addresses.set(item.localId, { ...addresses.get(item.localId)!, slug, parentId, published: before!.isHomepage || data.published });
    } else {
      statements.push(db.insert(pages).values({ id: item.localId, ...values, isHomepage, publishedAt: data.published ? now : null, authorId: actor.id, createdAt: now }));
      addresses.set(item.localId, { id: item.localId, slug, parentId, type: data.type, published: data.published, path: null, locale: data.locale, translationGroup: data.translationGroup, isHomepage });
      if (data.published && data.contentJson) revision(pageRevisions, item.localId, data.contentJson, data.title);
    }
    pageSettingsRow(item.localId, data.settings);
  }

  const existingEntries = new Set((await db.select({ id: entries.id }).from(entries).where(isNull(entries.deletedAt))).map((row) => row.id));
  const entryItems = of('entries');
  const arriving = new Set([...existingEntries, ...entryItems.map((item) => item.localId)]);
  for (const item of entryItems) {
    const data = item.data as unknown as SiteFile['entries'][number];
    const type = types.get(data.type)!;
    const relations = (values: Record<string, unknown>) => {
      const result = { ...values };
      // A reference to something that does not arrive is left out
      for (const field of type.fields.filter((one) => one.type === 'relation')) {
        if (Array.isArray(result[field.key])) result[field.key] = (result[field.key] as string[]).filter((id) => arriving.has(id));
      }
      return result;
    };
    const values = relations(data.data);
    const draft = data.draftData ? relations(data.draftData) : null;
    const replace = item.action === 'replace';
    const slug = replace ? data.slug : free(data.slug, (candidate) => entrySlugs.has(`${type.id}/${data.locale}/${candidate}`));
    entrySlugs.add(`${type.id}/${data.locale}/${slug}`);
    const row = { locale: data.locale, translationGroup: data.translationGroup, title: data.title, data: values, draftData: draft, contentJson: data.contentJson, draftJson: data.draftJson, settings: data.settings, published: data.published, access: data.access, updatedAt: now };
    if (replace) {
      const [before] = await db.select().from(entries).where(eq(entries.id, item.localId));
      later.push(db.insert(entryRevisions).values({ id: randomUUID(), pageId: item.localId, contentJson: before!.draftJson ?? before!.contentJson ?? {}, data: before!.draftData ?? before!.data, title: before!.title, kind: 'import', createdBy: actor.id, createdAt: now }));
      statements.push(db.update(entries).set({ ...row, version: before!.version + 1 }).where(eq(entries.id, item.localId)));
      addresses.set(item.localId, { ...addresses.get(item.localId)!, published: data.published });
    } else {
      statements.push(db.insert(entries).values({ id: item.localId, typeId: type.id, slug, ...row, publishedAt: data.published ? now : null, authorId: actor.id, createdAt: now }));
      addresses.set(item.localId, { id: item.localId, slug, parentId: null, type: 'entry', base: baseOfType(type, blogBasePath), published: data.published, path: null, locale: data.locale });
    }
    later.push(...indexStatements(type.fields, item.localId, draft ?? values));
    const assigned = data.termIds.filter((id) => termIds.has(id));
    later.push(db.delete(entryTerms).where(eq(entryTerms.entryId, item.localId)));
    if (assigned.length > 0) later.push(db.insert(entryTerms).values(assigned.map((termId) => ({ entryId: item.localId, termId }))));
  }

  // ─── Menus
  for (const item of of('menus')) {
    const data = item.data as unknown as { name: string; locale: string; translationGroup: string | null; items: MenuItem[] };
    if (item.action === 'replace') {
      statements.push(db.update(menus).set({ name: data.name, updatedAt: now }).where(eq(menus.id, item.localId)));
      statements.push(db.delete(menuItems).where(eq(menuItems.menuId, item.localId)));
    } else {
      statements.push(db.insert(menus).values({ id: item.localId, name: data.name, locale: data.locale, translationGroup: data.translationGroup, createdAt: now, updatedAt: now }));
    }
    const walk = (list: MenuItem[], parentId: string | null) => list.forEach(({ children, ...entry }, position) => {
      const id = randomUUID();
      later.push(db.insert(menuItems).values({ ...entry, id, menuId: item.localId, parentId, position }));
      walk(children, id);
    });
    walk(data.items, null);
  }

  // ─── Redirects and settings
  if (actor.permissions.includes('pages.update')) {
    for (const redirect of site.redirects) {
      if (!redirect.fromPath.startsWith('/') || !redirect.toPath.startsWith('/') || redirect.toPath.startsWith('//') || isReservedAddress(redirect.fromPath)) continue;
      later.push(db.insert(redirects).values({ id: randomUUID(), ...redirect, createdAt: now, updatedAt: now }).onConflictDoNothing());
    }
  }
  // Settings and theme have one place, so they are only taken when asked to, or on a new site
  const fresh = local.pages.length === 0 && local.entries.length === 0;
  const takeSingle = (key: string) => fresh || (options.choices?.[key] ?? options.conflicts) === 'replace';
  const changedKeys: string[] = [];
  if (site.settings && actor.permissions.includes('settings.update') && takeSingle('settings')) {
    const wanted = updateSettingsSchema.safeParse(Object.fromEntries(Object.entries(site.settings).filter(([key, value]) => (movableSettings as string[]).includes(key) && value !== '')));
    if (!wanted.success) plan.notes.push('The settings of the file are not valid and were left out.');
    for (const [key, value] of Object.entries(wanted.success ? wanted.data : {})) {
      changedKeys.push(key);
      statements.push(db.insert(siteSettings).values({ key, value, updatedAt: now }).onConflictDoUpdate({ target: siteSettings.key, set: { value, updatedAt: now } }));
    }
  }
  const theme = site.theme && actor.permissions.includes('theme.update') && takeSingle('theme') ? themeUpdateSchema.safeParse(site.theme) : null;
  if (theme && !theme.success) plan.notes.push('The theme of the file is not valid and was left out.');

  // ─── What came from where, so that the next import finds it
  for (const item of plan.list) {
    if (item.action === 'skip' && !item.exists) continue;
    const ref = { source: site.source, kind: item.report.kind, externalId: item.item.id, localId: item.localId };
    later.push(db.insert(importRefs).values(ref).onConflictDoUpdate({ target: [importRefs.source, importRefs.kind, importRefs.externalId], set: { localId: item.localId } }));
  }

  // New addresses: the stored ones of new rows are set from the plan
  const addressPlan = await planAddresses([...addresses.values()]);
  const all = [...statements, ...later, ...addressPlan.statements];
  if (all.length > 0) await runBatch(all);

  if (theme?.success) {
    await updateStoredTheme((stored) => ({ ...stored, ...theme.data }), { sections: Object.keys(theme.data), origin: { user: actor } });
  }
  clearSettingsCache();
  if (changedKeys.length > 0) await hooks.actions.emit('settings.updated', { keys: changedKeys, reset: false, user: actor });
  await refreshMediaCache();

  const created = ready.filter((item) => item.action === 'create').length;
  const replaced = ready.filter((item) => item.action === 'replace').length;
  return { ...report(plan), created, replaced, skipped: plan.list.length - created - replaced };
}

interface MenuItem {
  id?: string;
  type: typeof menuItems.$inferInsert['type'];
  label: string;
  targetId: string | null;
  url: string;
  newTab: boolean;
  cssClass: string;
  conditions: typeof menuItems.$inferInsert['conditions'];
  children: MenuItem[];
}

