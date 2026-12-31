// Navigation menus. A menu is stored and written as a whole. Entries point to pages and entries by ID,
// so their address and title are looked up when a page is rendered

import { randomUUID } from 'crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import {
  hiddenDevices, rulesUsePersonalData, DEVICES,
  type SiteLanguage, type Menu, type MenuItemInput, type MenuSave, type MenuTarget, type ResolvedMenuItem, type VisibilityContext,
} from '@pagepress/types';
import { db } from './db.js';
import { entries, menuItems, menus, pages, type MenuItemRow } from './schema.js';
import { runBatch } from './page-paths.js';
import { notFound } from './errors.js';

const itemsOf = (menuId: string) => db.select().from(menuItems)
  .where(eq(menuItems.menuId, menuId)).orderBy(asc(menuItems.position));

/** What the entries point to. A trashed or deleted one is `missing` */
async function loadTargets(rows: readonly MenuItemRow[]): Promise<Map<string, MenuTarget>> {
  const idsOf = (type: 'page' | 'entry') =>
    [...new Set(rows.flatMap((row) => (row.type === type && row.targetId ? [row.targetId] : [])))];
  const targets = new Map<string, MenuTarget>();

  const add = (type: 'page' | 'entry', row: {
    id: string; title: string; path: string | null; published: boolean; deletedAt: Date | null;
  }) => {
    targets.set(row.id, {
      type,
      id: row.id,
      title: row.title,
      path: row.path ?? '',
      status: row.deletedAt ? 'missing' : row.published && row.path ? 'live' : 'offline',
    });
  };

  const pageIds = idsOf('page');
  if (pageIds.length > 0) {
    const found = await db.select({
      id: pages.id, title: pages.title, path: pages.path, published: pages.published,
      deletedAt: pages.deletedAt, isHomepage: pages.isHomepage, type: pages.type,
    }).from(pages).where(inArray(pages.id, pageIds));
    for (const row of found) {
      if (row.type === 'page') add('page', { ...row, path: row.isHomepage ? '/' : row.path });
    }
  }
  const entryIds = idsOf('entry');
  if (entryIds.length > 0) {
    const found = await db.select({
      id: entries.id, title: entries.title, path: entries.path, published: entries.published, deletedAt: entries.deletedAt,
    }).from(entries).where(inArray(entries.id, entryIds));
    for (const row of found) add('entry', row);
  }
  return targets;
}

/** The translations of rows into a language, by the ID that was asked for */
async function translatedIds(table: typeof menus | typeof pages | typeof entries, ids: string[], locale: string): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  if (ids.length === 0) return result;
  const own = await db.select({ id: table.id, group: table.translationGroup }).from(table).where(inArray(table.id, ids));
  const groups = own.map((row) => row.group ?? row.id);
  const found = await db.select({ id: table.id, group: table.translationGroup }).from(table)
    .where(and(inArray(table.translationGroup, groups), eq(table.locale, locale)));
  const byGroup = new Map(found.map((row) => [row.group, row.id]));
  for (const row of own) {
    const id = byGroup.get(row.group ?? row.id);
    if (id) result.set(row.id, id);
  }
  return result;
}

/**
 * Point entries at the translation of their page where it is live. Without one they stay on the
 * main language, or are left out when the site hides what is not translated
 */
async function translateTargets(rows: readonly MenuItemRow[], targets: Map<string, MenuTarget>, locale: string, fallback: boolean): Promise<void> {
  for (const [type, table] of [['page', pages], ['entry', entries]] as const) {
    const ids = [...new Set(rows.flatMap((row) => (row.type === type && row.targetId ? [row.targetId] : [])))];
    const translated = await translatedIds(table, ids, locale);
    const live = await loadTargets([...translated.values()].map((targetId) => ({ type, targetId }) as MenuItemRow));
    const own = new Set((ids.length ? await db.select({ id: table.id }).from(table)
      .where(and(inArray(table.id, ids), eq(table.locale, locale))) : []).map((row) => row.id));
    for (const id of ids) {
      const found = live.get(translated.get(id) ?? '');
      if (found?.status === 'live') targets.set(id, found);
      else if (!fallback && !own.has(id)) targets.delete(id);
    }
  }
}

/** The stored rows as a tree. An entry whose parent is gone is shown at the top, not dropped */
function toTree<T>(rows: readonly MenuItemRow[], make: (row: MenuItemRow, children: T[]) => T | null): T[] {
  const ids = new Set(rows.map((row) => row.id));
  const byParent = new Map<string | null, MenuItemRow[]>();
  for (const row of rows) {
    const parent = row.parentId && ids.has(row.parentId) ? row.parentId : null;
    byParent.set(parent, [...(byParent.get(parent) ?? []), row]);
  }
  const level = (parent: string | null): T[] => (byParent.get(parent) ?? []).flatMap((row) => {
    const made = make(row, level(row.id));
    return made ? [made] : [];
  });
  return level(null);
}

export function listMenus() {
  return db.select({ id: menus.id, name: menus.name, locale: menus.locale, translationGroup: menus.translationGroup }).from(menus).orderBy(asc(menus.name));
}

async function menuRow(id: string) {
  const [menu] = await db.select({ id: menus.id, name: menus.name }).from(menus).where(eq(menus.id, id));
  if (!menu) throw notFound('Menu not found');
  return menu;
}

/** A menu for the editor, with all entries, also the ones that the site does not show */
export async function getMenu(id: string): Promise<Menu> {
  const menu = await menuRow(id);
  const rows = await itemsOf(id);
  return {
    ...menu,
    items: toTree<MenuItemInput>(rows, (row, children) => ({
      id: row.id, type: row.type, label: row.label, targetId: row.targetId, url: row.url,
      newTab: row.newTab, cssClass: row.cssClass, conditions: row.conditions ?? null, children,
    })),
    targets: Object.fromEntries(await loadTargets(rows)),
  };
}

export async function createMenu(name: string): Promise<string> {
  const id = randomUUID();
  await db.insert(menus).values({ id, name });
  return id;
}

/** Replace the name and all entries in one batch */
export async function saveMenu(id: string, input: MenuSave): Promise<void> {
  await menuRow(id);
  // An ID is only kept when it already is one of this menu, so that nobody can take another's
  const free = new Set((await itemsOf(id)).map((row) => row.id));
  const rows: Array<typeof menuItems.$inferInsert> = [];
  const walk = (items: ReadonlyArray<MenuSave['items'][number] | MenuItemInput>, parentId: string | null) => {
    items.forEach((item, position) => {
      const own = item.id && free.delete(item.id) ? item.id : randomUUID();
      const points = item.type === 'page' || item.type === 'entry';
      rows.push({
        id: own, menuId: id, parentId, position, label: item.label, type: item.type,
        targetId: points ? item.targetId : null, url: item.type === 'url' ? item.url : '',
        newTab: item.newTab, cssClass: item.cssClass, conditions: item.conditions,
      });
      walk(item.children as MenuItemInput[], own);
    });
  };
  walk(input.items, null);

  const statements: BatchItem<'sqlite'>[] = [
    db.update(menus).set({ name: input.name, updatedAt: new Date() }).where(eq(menus.id, id)),
    db.delete(menuItems).where(eq(menuItems.menuId, id)),
  ];
  if (rows.length > 0) statements.push(db.insert(menuItems).values(rows));
  await runBatch(statements);
}

export async function deleteMenu(id: string): Promise<{ name: string }> {
  const menu = await menuRow(id);
  await runBatch([
    db.delete(menuItems).where(eq(menuItems.menuId, id)),
    db.delete(menus).where(eq(menus.id, id)),
  ]);
  return menu;
}

/**
 * The entries that a visitor gets: without what is offline or deleted, and without those whose
 * conditions hide them on every device. The entries below a hidden one go with it.
 * Null when there is no such menu
 */
export async function visibleMenu(
  menuId: string,
  visibility: VisibilityContext,
  lang?: SiteLanguage,
): Promise<{ name: string; items: ResolvedMenuItem[]; personal: boolean } | null> {
  const locale = lang?.locale ?? '';
  // The translation of the menu, else the menu itself
  if (locale) menuId = (await translatedIds(menus, [menuId], locale)).get(menuId) ?? menuId;
  const [menu] = await db.select({ name: menus.name }).from(menus).where(eq(menus.id, menuId));
  if (!menu) return null;
  const rows = await itemsOf(menuId);
  const targets = await loadTargets(rows);
  if (locale) await translateTargets(rows, targets, locale, !!lang?.fallback);
  const personal = rows.some((row) => rulesUsePersonalData(row.conditions ?? undefined));

  const items = toTree<ResolvedMenuItem>(rows, (row, children) => {
    const hiddenOn = hiddenDevices(row.conditions ?? undefined, visibility);
    if (hiddenOn.length === DEVICES.length) return null;
    const target = row.targetId ? targets.get(row.targetId) : undefined;
    if ((row.type === 'page' || row.type === 'entry') && target?.status !== 'live') return null;
    return {
      id: row.id,
      label: row.label || target?.title || '',
      url: row.type === 'url' ? row.url : target?.path ?? null,
      ...(row.newTab && { newTab: true }),
      ...(row.cssClass && { cssClass: row.cssClass }),
      ...(hiddenOn.length > 0 && { hiddenOn }),
      children,
    };
  });
  return { name: menu.name, items, personal };
}

/** Mark the current page, and the entries above it: in the menu, and the pages above it on the site */
export function markCurrent(items: ResolvedMenuItem[], path: string, above: ReadonlySet<string>): ResolvedMenuItem[] {
  return items.map((item) => {
    const children = markCurrent(item.children ?? [], path, above);
    const current = !!path && item.url === path;
    const currentParent = !current && ((!!item.url && above.has(item.url))
      || children.some((child) => child.current || child.currentParent));
    return { ...item, children, current, currentParent };
  });
}
