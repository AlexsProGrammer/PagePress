// Translations. One thing per language, connected by a group: the ID of the first one. "Translate"
// makes a copy as a draft, which keeps the design. The version it was copied from tells whether the
// original has changed since

import { randomUUID } from 'crypto';
import { and, eq, or } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import {
  extraLanguages, languageName, type Translation, type TranslatableKind,
} from '@pagepress/types';
import { getBlock } from '@pagepress/blocks';
import { db } from './db.js';
import { entries, entryTerms, globalElements, menuItems, menus, pages, pageSettings, terms, contentTypes } from './schema.js';
import { getSettings } from './settings-service.js';
import { loadAddressRows, planAddresses, runBatch } from './page-paths.js';
import { indexStatements } from './entry-index.js';
import { toContentType } from './content-types.js';
import { generateUniqueSlug } from './slug.js';
import { uniqueSlug } from './entries.js';
import { assertCodeAllowed } from './code-guard.js';
import { hooks } from './hooks.js';
import { badRequest, conflict, notFound } from './errors.js';
import type { PageActor } from './page-service.js';

type Content = Record<string, unknown>;

interface Member {
  id: string;
  title: string;
  locale: string;
  translationGroup: string | null;
  sourceVersion: number | null;
  version: number;
  published: boolean;
}

const tables = { page: pages, entry: entries, element: globalElements, menu: menus, term: terms } as const;

/** The things of a group that are not in the trash */
async function membersOf(kind: TranslatableKind, id: string): Promise<{ self: Member; all: Member[] }> {
  const table = tables[kind];
  const read = async (where: ReturnType<typeof eq>): Promise<Member[]> => {
    const rows = await db.select().from(table).where(where);
    return rows.flatMap((row) => {
      if ('deletedAt' in row && row.deletedAt) return [];
      return [{
        id: row.id,
        title: 'title' in row ? row.title : (row as { name: string }).name,
        locale: row.locale,
        translationGroup: row.translationGroup,
        sourceVersion: 'sourceVersion' in row ? row.sourceVersion : null,
        version: 'version' in row ? row.version : 0,
        published: 'published' in row ? row.published : true,
      }];
    });
  };
  const [self] = await read(eq(table.id, id));
  if (!self) throw notFound('Not found');
  const group = self.translationGroup ?? self.id;
  const all = await read(or(eq(table.translationGroup, group), eq(table.id, group))!);
  return { self, all };
}

/** Every language of the site, with what there is in it */
export async function translationsOf(kind: TranslatableKind, id: string): Promise<Translation[]> {
  const settings = await getSettings();
  const { self, all } = await membersOf(kind, id);
  const original = all.find((one) => one.id === (self.translationGroup ?? self.id));
  return ['', ...extraLanguages(settings)].map((locale) => {
    const found = all.find((one) => one.locale === locale);
    const tag = locale || settings.language;
    return {
      locale, tag, name: languageName(tag),
      id: found?.id ?? null,
      title: found?.title ?? '',
      published: found?.published ?? false,
      outdated: !!found && !!original && found.id !== original.id && found.sourceVersion !== null && original.version > found.sourceVersion,
    };
  });
}

/** The translator has seen the changes of the original */
export async function markUpToDate(kind: TranslatableKind, id: string): Promise<void> {
  if (kind !== 'page' && kind !== 'entry' && kind !== 'element') return;
  const { self, all } = await membersOf(kind, id);
  const original = all.find((one) => one.id === self.translationGroup);
  if (!original || original.id === self.id) throw badRequest('This is not a translation');
  const table = tables[kind];
  await db.update(table).set({ sourceVersion: original.version }).where(eq(table.id, id));
}

// ─── Texts ─────────────────────────────────────────────────────────────

/** Send the texts of the elements to a translation service, when a plugin offers one */
async function translateContent<T extends Content>(content: T, title: string, from: string, to: string): Promise<{ content: T; title: string }> {
  if (!hooks.filters.has('content.translate')) return { content, title };
  const copy = structuredClone(content);
  const places: Array<{ props: Content; key: string }> = [];
  for (const node of Object.values(copy) as Array<{ type?: { resolvedName?: string } | string; props?: Content }>) {
    const type = typeof node?.type === 'string' ? node.type : node?.type?.resolvedName;
    const block = type ? getBlock(type) : undefined;
    if (!block || !node.props) continue;
    for (const [key, control] of Object.entries(block.controls)) {
      if (control.type !== 'text' && control.type !== 'richtext') continue;
      for (const name of control.type === 'richtext' ? [key, control.htmlProp] : [key]) {
        if (typeof node.props[name] === 'string' && node.props[name]) places.push({ props: node.props, key: name });
      }
    }
  }
  const texts = [title, ...places.map(({ props, key }) => String(props[key]))];
  const result = await hooks.filters.apply('content.translate', texts, { from, to });
  if (result.length !== texts.length) return { content, title };
  places.forEach(({ props, key }, index) => { props[key] = result[index + 1]; });
  return { content: copy, title: result[0] || title };
}

// ─── Making a translation ──────────────────────────────────────────────

/** The translation of a thing in a language, else the thing itself */
async function inLanguage(kind: TranslatableKind, id: string, locale: string): Promise<string> {
  const table = tables[kind];
  const [row] = await db.select({ group: table.translationGroup }).from(table).where(eq(table.id, id));
  if (!row) return id;
  const group = row.group ?? id;
  const [found] = await db.select({ id: table.id }).from(table)
    .where(and(or(eq(table.translationGroup, group), eq(table.id, group)), eq(table.locale, locale)));
  return found?.id ?? id;
}

/** Copy a thing into another language. Returns the ID of the copy */
export async function createTranslation(actor: PageActor, kind: TranslatableKind, id: string, locale: string): Promise<{ id: string; title: string }> {
  const settings = await getSettings();
  if (locale !== '' && !extraLanguages(settings).includes(locale)) throw badRequest('The site does not have this language');
  const { self, all } = await membersOf(kind, id);
  if (all.some((one) => one.locale === locale)) throw conflict('There is a translation in this language already');

  const group = self.translationGroup ?? self.id;
  const from = self.locale || settings.language;
  const to = locale || settings.language;
  const newId = randomUUID();
  const now = new Date();
  const statements: BatchItem<'sqlite'>[] = [];
  const table = tables[kind];
  // The first translation puts the original into its own group
  if (!self.translationGroup) statements.push(db.update(table).set({ translationGroup: group }).where(eq(table.id, self.id)));
  let title = self.title;

  if (kind === 'page') {
    const [source] = await db.select().from(pages).where(eq(pages.id, id));
    const original = source!.draftJson ?? source!.contentJson ?? {};
    assertCodeAllowed(actor, original, original);
    const translated = await translateContent(original, source!.title, from, to);
    title = translated.title;
    const parentId = source!.parentId ? await inLanguage('page', source!.parentId, locale) : null;
    const rows = await loadAddressRows();
    const taken = rows.some((row) => row.type !== 'entry' && (row.locale ?? '') === locale && row.slug === source!.slug);
    const slug = taken ? await generateUniqueSlug(source!.slug, undefined, locale) : source!.slug;
    const plan = await planAddresses([
      ...rows.map((row) => (row.id === self.id ? { ...row, translationGroup: group } : row)),
      { id: newId, slug, parentId, type: source!.type, published: false, path: null, locale, translationGroup: group },
    ]);
    const [own] = await db.select().from(pageSettings).where(eq(pageSettings.pageId, id));
    statements.push(
      db.insert(pages).values({
        id: newId, title, slug, parentId, locale, translationGroup: group, sourceVersion: source!.version,
        contentJson: translated.content, type: source!.type, templateType: source!.templateType,
        conditions: source!.conditions, access: source!.access, published: false, isHomepage: false,
        authorId: actor.id, createdAt: now, updatedAt: now,
      }),
      ...(own ? [db.insert(pageSettings).values({ pageId: newId, settings: own.settings })] : []),
      ...plan.statements,
    );
  } else if (kind === 'entry') {
    const [source] = await db.select().from(entries).where(eq(entries.id, id));
    const [typeRow] = await db.select().from(contentTypes).where(eq(contentTypes.id, source!.typeId));
    const type = toContentType(typeRow!);
    const original = source!.draftJson ?? source!.contentJson;
    if (original) assertCodeAllowed(actor, original, original);
    const translated = await translateContent(original ?? {}, source!.title, from, to);
    title = translated.title;
    const data = source!.draftData ?? source!.data;
    const [same] = await db.select({ id: entries.id }).from(entries)
      .where(and(eq(entries.typeId, source!.typeId), eq(entries.locale, locale), eq(entries.slug, source!.slug)));
    const slug = same ? await uniqueSlug(source!.typeId, source!.slug, locale) : source!.slug;
    const rows = await loadAddressRows();
    const base = rows.find((row) => row.id === id)?.base ?? null;
    const plan = await planAddresses([...rows, { id: newId, slug, parentId: null, type: 'entry', base, published: false, path: null, locale }]);
    const assigned = await db.select().from(entryTerms).where(eq(entryTerms.entryId, id));
    const termIds = await Promise.all(assigned.map((row) => inLanguage('term', row.termId, locale)));
    statements.push(
      db.insert(entries).values({
        id: newId, typeId: source!.typeId, title, slug, data, locale, translationGroup: group, sourceVersion: source!.version,
        contentJson: original ? translated.content : null, settings: source!.settings, access: source!.access,
        authorId: actor.id, createdAt: now, updatedAt: now,
      }),
      ...indexStatements(type.fields, newId, data),
      ...(termIds.length > 0 ? [db.insert(entryTerms).values(termIds.map((termId) => ({ entryId: newId, termId })))] : []),
      ...plan.statements,
    );
  } else if (kind === 'element') {
    const [source] = await db.select().from(globalElements).where(eq(globalElements.id, id));
    const original = source!.draftJson ?? source!.contentJson;
    assertCodeAllowed(actor, original, original);
    const translated = await translateContent(original, source!.title, from, to);
    title = translated.title;
    statements.push(db.insert(globalElements).values({
      id: newId, title, locale, translationGroup: group, sourceVersion: source!.version,
      contentJson: translated.content, createdBy: actor.id, createdAt: now, updatedAt: now,
    }));
  } else if (kind === 'menu') {
    const items = await db.select().from(menuItems).where(eq(menuItems.menuId, id));
    const ids = new Map(items.map((item) => [item.id, randomUUID()]));
    const copies = await Promise.all(items.map(async (item) => ({
      ...item,
      id: ids.get(item.id)!,
      menuId: newId,
      parentId: item.parentId ? ids.get(item.parentId) ?? null : null,
      targetId: item.targetId && (item.type === 'page' || item.type === 'entry') ? await inLanguage(item.type, item.targetId, locale) : item.targetId,
    })));
    title = `${self.title} (${to})`;
    statements.push(db.insert(menus).values({ id: newId, name: title, locale, translationGroup: group }));
    if (copies.length > 0) statements.push(db.insert(menuItems).values(copies));
  } else {
    const [term] = await db.select().from(terms).where(eq(terms.id, id));
    const parentId = term!.parentId ? await inLanguage('term', term!.parentId, locale) : null;
    statements.push(db.insert(terms).values({ ...term!, id: newId, parentId, locale, translationGroup: group }));
  }

  await runBatch(statements);
  return { id: newId, title };
}

