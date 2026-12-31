// PagePress v0.0.32 - 2026-12-30
// Finding, loading and protecting global elements

import { eq, inArray } from 'drizzle-orm';
import { globalElementRefs, markedElements } from '@pagepress/types';
import { db } from './db.js';
import { contentTypes, entries, globalElements, pages } from './schema.js';
import { unprocessable } from './errors.js';

type Content = Record<string, unknown>;

/**
 * The published content of every global element, if any of `contents` refers to one.
 * One query, however many there are and however deep they are nested
 */
export async function loadGlobalElements(contents: unknown[], locale = ''): Promise<Map<string, Content>> {
  if (globalElementRefs(contents).length === 0) return new Map();
  const rows = await db.select({
    id: globalElements.id, contentJson: globalElements.contentJson,
    locale: globalElements.locale, translationGroup: globalElements.translationGroup,
  }).from(globalElements);
  const found = new Map(rows.map((row) => [row.id, row.contentJson]));
  // Pages refer to the element of the main language: its translation takes its place
  if (locale) {
    for (const row of rows) {
      if (row.locale === locale && row.translationGroup) found.set(row.translationGroup, row.contentJson);
    }
  }
  return found;
}

/** The content of the elements referred to directly, once per reference */
export async function referencedContents(content: unknown): Promise<Content[]> {
  const refs = globalElementRefs(content);
  if (refs.length === 0) return [];
  const rows = await db
    .select({ id: globalElements.id, contentJson: globalElements.contentJson })
    .from(globalElements)
    .where(inArray(globalElements.id, refs));
  const byId = new Map(rows.map((row) => [row.id, row.contentJson]));
  return refs.map((id) => byId.get(id)).filter((c): c is Content => c !== undefined);
}

/** Throw 422 if the element would contain itself, directly or through other elements */
export async function assertNoCycle(elementId: string, content: Content): Promise<void> {
  const open = globalElementRefs(content);
  if (open.length === 0) return;

  const rows = await db
    .select({ id: globalElements.id, contentJson: globalElements.contentJson, draftJson: globalElements.draftJson })
    .from(globalElements);
  // Drafts count too: publishing them must not close a circle
  const inside = new Map(rows.map((row) => [row.id, globalElementRefs([row.contentJson, row.draftJson])]));
  const seen = new Set<string>();

  while (open.length > 0) {
    const id = open.pop()!;
    if (id === elementId) throw unprocessable('A global element cannot contain itself');
    if (seen.has(id)) continue;
    seen.add(id);
    open.push(...(inside.get(id) ?? []));
  }
}

export interface ElementUses {
  /** Pages, templates and entries. `entry` marks the last, whose `type` is the slug of the content type */
  pages: Array<{ id: string; title: string; type: string; entry?: boolean }>;
  globalElements: Array<{ id: string; name: string }>;
}

/**
 * Where each element is used, on the live site or in a draft. Marks that earlier versions
 * left on a page count as a use
 */
export async function findUses(ids: string[]): Promise<Map<string, ElementUses>> {
  const uses = new Map<string, ElementUses>(ids.map((id) => [id, { pages: [], globalElements: [] }]));
  if (ids.length === 0) return uses;

  const found = (content: unknown[]) => {
    const refs = new Set(globalElementRefs(content));
    return ids.filter((id) => refs.has(id) || content.some((one) => markedElements(one, id) > 0));
  };

  const allPages = await db
    .select({ id: pages.id, title: pages.title, type: pages.type, contentJson: pages.contentJson, draftJson: pages.draftJson })
    .from(pages);
  for (const { contentJson, draftJson, ...page } of allPages) {
    for (const id of found([contentJson, draftJson])) uses.get(id)!.pages.push(page);
  }

  const allEntries = await db
    .select({ id: entries.id, title: entries.title, type: contentTypes.slug, contentJson: entries.contentJson, draftJson: entries.draftJson })
    .from(entries).innerJoin(contentTypes, eq(contentTypes.id, entries.typeId));
  for (const { contentJson, draftJson, ...entry } of allEntries) {
    for (const id of found([contentJson, draftJson])) uses.get(id)!.pages.push({ ...entry, entry: true });
  }

  const elements = await db
    .select({ id: globalElements.id, name: globalElements.title, contentJson: globalElements.contentJson, draftJson: globalElements.draftJson })
    .from(globalElements);
  for (const { id: parent, name, contentJson, draftJson } of elements) {
    for (const id of found([contentJson, draftJson])) {
      if (id !== parent) uses.get(id)!.globalElements.push({ id: parent, name });
    }
  }
  return uses;
}
