// PagePress v0.0.43 - 2026-12-31
// The trash of pages, posts, templates and section templates.
//
// A trashed page is unpublished and gives up its address and slug, so that another page can
// take them. What it gave up is kept in `trashed` and given back on restore.

import { and, eq, inArray, isNotNull, isNull, lt, or } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { TRASH_DAYS, type TakenAddress } from '@pagepress/types';
import type { Origin } from '@pagepress/plugin-sdk';
import { db } from './db.js';
import { hooks } from './hooks.js';
import { entries, pages, sectionTemplates, type Page } from './schema.js';
import { purgeEntries } from './entries.js';
import { loadAddressRows, planAddresses, runBatch, type AddressRow } from './page-paths.js';
import { generateUniqueSlug, isValidSlug } from './slug.js';
import { AppError, badRequest, conflict, notFound } from './errors.js';

export interface TrashFailure {
  id: string;
  title: string;
  error: AppError;
}

const SYSTEM_TYPES = ['header', 'footer', 'notfound'];

/**
 * Move pages to the trash, all that can be in one batch. A template that is in use needs
 * `replacementId`, the template that takes its place
 */
export async function trashPages(
  ids: string[],
  event: Origin & { bulk?: boolean },
  replacementId?: string,
): Promise<{ done: Page[]; failed: TrashFailure[] }> {
  const found = await db.select().from(pages).where(and(inArray(pages.id, ids), isNull(pages.deletedAt)));
  const failed: TrashFailure[] = ids
    .filter((id) => !found.some((page) => page.id === id))
    .map((id) => ({ id, title: id, error: notFound('Page not found') }));
  const chosen = new Map(found.map((page) => [page.id, page]));
  const refuse = (page: Page, error: AppError) => {
    chosen.delete(page.id);
    failed.push({ id: page.id, title: page.title, error });
  };

  const [replacement] = replacementId
    ? await db.select().from(pages).where(and(eq(pages.id, replacementId), eq(pages.type, 'template'), isNull(pages.deletedAt))).limit(1)
    : [];
  if (replacementId && (!replacement || chosen.has(replacementId))) throw badRequest('The replacement template does not exist');

  const now = new Date();
  const swaps: BatchItem<'sqlite'>[] = [];
  for (const page of found) {
    if (page.isHomepage) {
      refuse(page, badRequest('Cannot delete the homepage. Set another page as homepage first.'));
      continue;
    }
    if (page.type !== 'template') continue;

    const assigned = [
      ...await db.select({ id: pages.id }).from(pages)
        .where(and(or(eq(pages.headerTemplateId, page.id), eq(pages.footerTemplateId, page.id)), isNull(pages.deletedAt)))
        .limit(1),
      ...await db.select({ id: entries.id }).from(entries)
        .where(and(or(eq(entries.headerTemplateId, page.id), eq(entries.footerTemplateId, page.id)), isNull(entries.deletedAt)))
        .limit(1),
    ];
    const siteWide = page.published && SYSTEM_TYPES.includes(page.templateType ?? '');
    if (assigned.length === 0 && !siteWide) continue;
    if (!replacement) {
      refuse(page, conflict('This template is in use. Choose a template that replaces it'));
      continue;
    }
    if (siteWide && !replacement.published) {
      refuse(page, badRequest('Publish the replacement template first'));
      continue;
    }
    swaps.push(
      db.update(pages).set({ headerTemplateId: replacement.id }).where(eq(pages.headerTemplateId, page.id)),
      db.update(pages).set({ footerTemplateId: replacement.id }).where(eq(pages.footerTemplateId, page.id)),
      db.update(entries).set({ headerTemplateId: replacement.id }).where(eq(entries.headerTemplateId, page.id)),
      db.update(entries).set({ footerTemplateId: replacement.id }).where(eq(entries.footerTemplateId, page.id)),
    );
    if (siteWide) swaps.push(db.update(pages).set({ templateType: page.templateType, updatedAt: now }).where(eq(pages.id, replacement.id)));
  }

  // A sub-page would lose its parent. Refusing one parent can leave another one with a sub-page
  const rows = await loadAddressRows();
  for (let again = true; again;) {
    again = false;
    for (const page of [...chosen.values()]) {
      if (rows.some((row) => row.parentId === page.id && !chosen.has(row.id))) {
        refuse(page, conflict('This page has sub-pages. Move or delete them first'));
        again = true;
      }
    }
  }

  const done = [...chosen.values()];
  if (done.length === 0) return { done, failed };

  const plan = await planAddresses(rows.filter((row) => !chosen.has(row.id)));
  await runBatch([
    ...swaps,
    ...done.map((page) => db
      .update(pages)
      .set({
        deletedAt: now,
        trashed: { slug: page.slug, published: page.published },
        // `~` is not allowed in a slug, so this clashes with nothing
        slug: `~${page.id}`,
        published: false,
        path: null,
        scheduledAt: null,
      })
      .where(eq(pages.id, page.id))),
    ...plan.statements,
  ]);
  for (const page of done) {
    await hooks.actions.emit('page.deleted', { ...event, page: { ...page, published: false, path: null }, replacementId });
  }
  return { done, failed };
}

/**
 * Bring pages back with their addresses. If one is taken, nothing is restored and the 409 names it,
 * so that a new slug can be sent in `slugs`
 */
export async function restorePages(ids: string[], slugs: Map<string, string>, mayPublish: boolean): Promise<Page[]> {
  if (ids.length === 0) return [];
  const found = await db.select().from(pages).where(and(inArray(pages.id, ids), isNotNull(pages.deletedAt)));
  if (found.length !== ids.length) throw notFound('Not in the trash any more');

  const rows = await loadAddressRows();
  const returning = new Set(ids);
  const used = new Set(rows.filter((row) => row.type !== 'entry').map((row) => row.slug));
  const taken: TakenAddress[] = [];
  const systemTypes = new Set(
    (await db.select({ templateType: pages.templateType }).from(pages)
      .where(and(eq(pages.type, 'template'), isNull(pages.deletedAt)))).map((row) => row.templateType),
  );

  const restored: Array<{ page: Page; row: AddressRow; templateType: Page['templateType'] }> = [];
  for (const page of found) {
    const slug = slugs.get(page.id) ?? page.trashed?.slug ?? page.id;
    if (slugs.has(page.id) && !isValidSlug(slug)) {
      throw badRequest('Invalid slug format. Use lowercase letters, numbers, and hyphens only.');
    }
    if (used.has(slug)) {
      taken.push({ id: page.id, title: page.title, slug, suggestion: await generateUniqueSlug(slug) });
    }
    used.add(slug);

    // Without its parent the page goes to the top level
    const hasParent = page.parentId !== null && (returning.has(page.parentId) || rows.some((row) => row.id === page.parentId));
    // There is only one header, footer and 404 page
    let templateType = page.templateType;
    if (templateType && SYSTEM_TYPES.includes(templateType)) {
      if (systemTypes.has(templateType)) templateType = 'custom';
      else systemTypes.add(templateType);
    }
    restored.push({
      page,
      templateType,
      row: {
        id: page.id, slug, type: page.type, path: null,
        parentId: hasParent ? page.parentId : null,
        published: mayPublish && (page.trashed?.published ?? false),
      },
    });
  }
  if (taken.length > 0) throw new AppError(409, 'CONFLICT', 'The address is taken. Choose a new one', { taken });

  const plan = await planAddresses([...rows, ...restored.map(({ row }) => row)]);
  await runBatch([
    ...restored.map(({ row, templateType }) => db
      .update(pages)
      .set({ deletedAt: null, trashed: null, slug: row.slug, parentId: row.parentId, published: row.published, templateType })
      .where(eq(pages.id, row.id))),
    ...plan.statements,
  ]);
  return found;
}

/** Delete trashed pages for good. Pages that are not in the trash are left alone */
export async function purgePages(ids: string[]): Promise<number> {
  const found = await db.select({ id: pages.id }).from(pages).where(and(inArray(pages.id, ids), isNotNull(pages.deletedAt)));
  const gone = found.map((row) => row.id);
  if (gone.length === 0) return 0;
  await db.batch([
    db.update(pages).set({ parentId: null }).where(inArray(pages.parentId, gone)),
    db.update(pages).set({ headerTemplateId: null }).where(inArray(pages.headerTemplateId, gone)),
    db.update(pages).set({ footerTemplateId: null }).where(inArray(pages.footerTemplateId, gone)),
    db.update(entries).set({ headerTemplateId: null }).where(inArray(entries.headerTemplateId, gone)),
    db.update(entries).set({ footerTemplateId: null }).where(inArray(entries.footerTemplateId, gone)),
    db.delete(pages).where(inArray(pages.id, gone)),
  ]);
  return gone.length;
}

/** Delete what has been in the trash for longer than 30 days */
export async function purgeExpiredTrash(now = Date.now()): Promise<number> {
  const before = new Date(now - TRASH_DAYS * 24 * 60 * 60 * 1000);
  const old = await db.select({ id: pages.id }).from(pages).where(lt(pages.deletedAt, before));
  const sections = await db.delete(sectionTemplates).where(lt(sectionTemplates.deletedAt, before));
  const oldEntries = await db.select({ id: entries.id }).from(entries).where(lt(entries.deletedAt, before));
  return sections.rowsAffected + await purgePages(old.map((row) => row.id))
    + await purgeEntries(oldEntries.map((row) => row.id));
}
