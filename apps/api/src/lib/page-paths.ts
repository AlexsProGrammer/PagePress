// PagePress v0.0.36 - 2026-12-30
// Public addresses of pages and posts, and the redirects that keep old addresses working.
//
// Every change to pages goes through planAddresses(). It works out the address of every page
// again and returns the statements that bring the stored ones in line, with the redirects for
// the addresses that moved. The caller runs them in the same batch as the change, so a change
// is either done completely or not at all. Running it again changes nothing that is right.

import { eq, inArray, isNull } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { randomUUID } from 'crypto';
import { extraLanguages, isReservedAddress, languagePrefix, type ContentTypeSettings } from '@pagepress/types';
import { db } from './db.js';
import { getSettings } from './settings-service.js';
import { contentTypes, entries, notFoundPaths, pages, redirects } from './schema.js';
import { badRequest, conflict } from './errors.js';

/** What the address logic needs to know about a page */
export interface AddressRow {
  id: string;
  slug: string;
  parentId: string | null;
  type: 'page' | 'template' | 'entry';
  /** Of an entry: the address its slug comes after. Null when its type has no public addresses */
  base?: string | null;
  published: boolean;
  /** The address as it is stored. NULL for a new page and for templates */
  path: string | null;
  /** Empty or left out for the main language */
  locale?: string;
  translationGroup?: string | null;
  isHomepage?: boolean;
}

export interface AddressChange {
  id: string;
  from: string | null;
  to: string | null;
  /** The page is live at `to` after the change */
  live: boolean;
}

export interface AddressPlan {
  /** Run after the change itself, in the same batch */
  statements: BatchItem<'sqlite'>[];
  changes: AddressChange[];
}

/** The address that the entries of a type come after. Null for types without public addresses */
export function baseOfType(type: { slug: string; settings: ContentTypeSettings }, blogBasePath: string): string | null {
  if (!type.settings.public) return null;
  return type.settings.basePath ?? (type.slug === 'post' ? blogBasePath : `/${type.slug}`);
}

/** Every page and entry. `blogBasePath` is where the posts are */
export async function loadAddressRows(blogBasePath?: string): Promise<AddressRow[]> {
  const blog = blogBasePath ?? (await getSettings()).blogBasePath;
  const pageRows = await db
    .select({
      id: pages.id,
      slug: pages.slug,
      parentId: pages.parentId,
      type: pages.type,
      published: pages.published,
      path: pages.path,
      locale: pages.locale,
      translationGroup: pages.translationGroup,
      isHomepage: pages.isHomepage,
    })
    .from(pages)
    .where(isNull(pages.deletedAt));
  const types = await db.select({ id: contentTypes.id, slug: contentTypes.slug, settings: contentTypes.settings }).from(contentTypes);
  const bases = new Map(types.map((type) => [type.id, baseOfType(type, blog)]));
  const entryRows = await db
    .select({ id: entries.id, slug: entries.slug, typeId: entries.typeId, published: entries.published, path: entries.path, locale: entries.locale })
    .from(entries)
    .where(isNull(entries.deletedAt));
  return [
    ...pageRows,
    ...entryRows.map(({ typeId, ...row }): AddressRow => ({ ...row, parentId: null, type: 'entry', base: bases.get(typeId) ?? null })),
  ];
}

/**
 * The address a page should have: its parent's address and its slug. Entries come after the base of
 * their type. Other languages have their code in front, and the translation of the homepage is only that code
 */
export function computeAddresses(rows: AddressRow[]): Map<string, string | null> {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const local = new Map<string, string | null>();
  const homes = new Set(rows.flatMap((row) => (row.isHomepage ? [row.translationGroup ?? row.id] : [])));

  /** The address without the language */
  const addressOf = (row: AddressRow, above: Set<string>): string | null => {
    const known = local.get(row.id);
    if (known !== undefined) return known;

    let address: string | null;
    if (row.type === 'template') {
      address = null;
    } else if (row.type === 'entry') {
      address = row.base ? `${row.base}/${row.slug}` : null;
    } else {
      // A loop is refused when it is made (assertParent). This only keeps a broken row from hanging the server
      const parent = row.parentId ? byId.get(row.parentId) : undefined;
      const parentAddress = parent && parent.type === 'page' && !above.has(parent.id)
        ? addressOf(parent, new Set([...above, row.id]))
        : null;
      address = parentAddress ? `${parentAddress}/${row.slug}` : `/${row.slug}`;
    }
    local.set(row.id, address);
    return address;
  };

  return new Map(rows.map((row) => {
    const address = addressOf(row, new Set());
    if (address === null || !row.locale) return [row.id, address];
    const home = !!row.translationGroup && row.type === 'page' && homes.has(row.translationGroup);
    return [row.id, `${languagePrefix(row.locale)}${home ? '' : address}`];
  }));
}

/** Follow the redirects that moved in this change, so that an old address points at the newest one */
function resolveMoves(path: string, moves: Map<string, string>): string {
  let target = path;
  const seen = new Set<string>();
  while (moves.has(target) && !seen.has(target)) {
    seen.add(target);
    target = moves.get(target)!;
  }
  return target;
}

/**
 * Work out the statements that make the stored addresses right, for the pages as they are after the change.
 * Throws before anything is written when two pages would share an address, or when a page takes a reserved one
 */
export async function planAddresses(rows: AddressRow[]): Promise<AddressPlan> {
  const expected = computeAddresses(rows);

  const owners = new Map<string, string>();
  for (const row of rows) {
    const address = expected.get(row.id);
    if (!address) continue;
    if (owners.has(address)) throw conflict(`The address ${address} is already used by another page or post`);
    owners.set(address, row.id);
  }

  const prefixes = extraLanguages(await getSettings()).map(languagePrefix);
  const changes: AddressChange[] = rows.flatMap((row) => {
    const to = expected.get(row.id) ?? null;
    if (to === row.path) return [];
    if (to !== null && !row.locale && prefixes.some((prefix) => to === prefix || to.startsWith(`${prefix}/`))) {
      throw badRequest(`The address ${to} is taken by a language of the site. Choose another slug`);
    }
    if (to !== null && isReservedAddress(to)) {
      throw badRequest(`The address ${to} is reserved by PagePress. Choose another slug`);
    }
    return [{ id: row.id, from: row.path, to, live: row.published && to !== null }];
  });
  // Addresses that a live page has now, and the ones that moved
  const liveAddresses = new Set<string>();
  for (const row of rows) {
    const address = expected.get(row.id);
    if (row.published && address) liveAddresses.add(address);
  }
  const moves = new Map<string, string>();
  for (const change of changes) {
    if (change.from && change.to) moves.set(change.from, change.to);
  }

  // The redirects after the change: old ones with their targets brought up to date, plus one for each
  // live page that moved. A redirect from an address that is live again is dropped, so nothing loops
  const existing = await db.select().from(redirects);
  const statusOf = new Map(existing.map((redirect) => [redirect.fromPath, redirect.status]));
  const next = new Map<string, { toPath: string; status: 301 | 302 }>();
  for (const redirect of existing) {
    const toPath = resolveMoves(redirect.toPath, moves);
    if (liveAddresses.has(redirect.fromPath) || toPath === redirect.fromPath) continue;
    next.set(redirect.fromPath, { toPath, status: redirect.status });
  }
  for (const change of changes) {
    if (!change.from || !change.to || !change.live || liveAddresses.has(change.from)) continue;
    next.set(change.from, { toPath: change.to, status: statusOf.get(change.from) ?? 301 });
  }

  const now = new Date();
  const statements: BatchItem<'sqlite'>[] = [];

  // Stored addresses go to NULL first, so that two pages swapping addresses do not clash on the unique index
  const entryIds = new Set(rows.filter((row) => row.type === 'entry').map((row) => row.id));
  const tableOf = (id: string) => (entryIds.has(id) ? entries : pages);
  for (const change of changes) {
    const table = tableOf(change.id);
    if (change.from !== null) statements.push(db.update(table).set({ path: null }).where(eq(table.id, change.id)));
  }
  for (const change of changes) {
    const table = tableOf(change.id);
    statements.push(db.update(table).set({ path: change.to }).where(eq(table.id, change.id)));
  }

  const removed = existing.filter((redirect) => !next.has(redirect.fromPath)).map((redirect) => redirect.fromPath);
  if (removed.length > 0) statements.push(db.delete(redirects).where(inArray(redirects.fromPath, removed)));

  for (const [fromPath, target] of next) {
    const current = existing.find((redirect) => redirect.fromPath === fromPath);
    if (current && current.toPath === target.toPath && current.status === target.status) continue;
    statements.push(db.insert(redirects)
      .values({ id: randomUUID(), fromPath, toPath: target.toPath, status: target.status, createdAt: now, updatedAt: now })
      .onConflictDoUpdate({ target: redirects.fromPath, set: { toPath: target.toPath, status: target.status, updatedAt: now } }));
  }

  // An address that now leads somewhere is no longer missing
  const handled = [...new Set([...next.keys(), ...changes.flatMap((change) => (change.live && change.to ? [change.to] : []))])];
  if (handled.length > 0) statements.push(db.delete(notFoundPaths).where(inArray(notFoundPaths.path, handled)));

  return { statements, changes };
}

/** Run statements in one batch: all of them happen, or none does */
export function runBatch(statements: BatchItem<'sqlite'>[]) {
  const [first, ...rest] = statements;
  if (!first) throw new Error('runBatch needs at least one statement');
  return db.batch([first, ...rest]);
}

/** Bring the stored addresses in line with the settings. Safe to run at any time */
export async function syncAddresses(): Promise<void> {
  const plan = await planAddresses(await loadAddressRows());
  if (plan.statements.length > 0) await runBatch(plan.statements);
}

/**
 * A page can go under another page only if that page is a page, exists, and is not the page itself or below it
 */
export function assertParent(rows: AddressRow[], pageId: string, parentId: string | null): void {
  if (parentId === null) return;
  if (parentId === pageId) throw badRequest('A page cannot be its own parent');

  const byId = new Map(rows.map((row) => [row.id, row]));
  let cursor = byId.get(parentId);
  if (!cursor) throw badRequest('The parent page does not exist');
  if (cursor.type !== 'page') throw badRequest('Only a page can be the parent of another page');

  for (let depth = 0; cursor && depth < 100; depth++) {
    if (cursor.id === pageId) throw badRequest('A page cannot be moved under one of its own sub-pages');
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
  }
}

/** The pages above a page, from the top down, for breadcrumbs */
export async function ancestorsOf(parentId: string | null): Promise<Array<{ title: string; path: string | null }>> {
  const chain: Array<{ title: string; path: string | null }> = [];
  let id = parentId;
  for (let depth = 0; id && depth < 50; depth++) {
    const [row] = await db
      .select({ title: pages.title, path: pages.path, parentId: pages.parentId })
      .from(pages)
      .where(eq(pages.id, id))
      .limit(1);
    if (!row) break;
    chain.unshift({ title: row.title, path: row.path });
    id = row.parentId;
  }
  return chain;
}
