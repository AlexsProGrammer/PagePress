// PagePress v0.0.35 - 2026-12-30
// Reads the media library: the API shape of a file, the lookup the renderer uses for images,
// and the places where a file is used before it is deleted

import { eq, or, sql } from 'drizzle-orm';
import { mediaKindOf, uploadUrl, type MediaItem, type MediaUsage } from '@pagepress/types';
import type { DatabaseInstance } from './db.js';
import { db } from './db.js';
import { globalElements, media, pages, entries, pageSettings, sectionTemplates, siteSettings, themeSettings, type Media } from './schema.js';

/** The API shape of a row */
export function toMediaItem(row: Media): MediaItem {
  return {
    id: row.id,
    filename: row.filename,
    originalName: row.originalName,
    title: row.title,
    url: uploadUrl(row.filename, !!row.access),
    access: row.access ?? null,
    mimeType: row.mimeType,
    kind: mediaKindOf(row.mimeType),
    size: row.size,
    width: row.width,
    height: row.height,
    altText: row.altText,
    folderId: row.folderId,
    focalPoint: row.focalPoint ?? null,
    variants: row.variants ?? [],
    uploadedBy: row.uploadedBy,
    createdAt: row.createdAt,
  };
}

// ─── Lookup for the renderer ───────────────────────────────────────────

/**
 * The renderer is synchronous, so the sizes and alt texts of the images are kept here.
 * It is filled at start and after every change to the library
 */
const byUrl = new Map<string, MediaItem>();

export async function refreshMediaCache(database: DatabaseInstance = db): Promise<void> {
  const rows = await database.select().from(media);
  byUrl.clear();
  for (const row of rows) byUrl.set(uploadUrl(row.filename, !!row.access), toMediaItem(row));
}

/** The library entry for an address on this site, if there is one */
export function mediaByUrl(url: string): MediaItem | undefined {
  return byUrl.get(url);
}

// ─── Where a file is used ──────────────────────────────────────────────

/**
 * Finds the places that link to a file of the library. Revisions are history and are not counted.
 * The address is searched as text in the stored JSON, which is exact because it is a UUID
 */
export async function findMediaUsage(filename: string): Promise<MediaUsage[]> {
  const needle = uploadUrl(filename);
  const found = (column: unknown) => sql`instr(${column}, ${needle}) > 0`;
  const usages: MediaUsage[] = [];

  const pageRows = await db
    .select({
      id: pages.id,
      title: pages.title,
      published: pages.published,
      live: found(pages.contentJson),
      draft: found(pages.draftJson),
    })
    .from(pages)
    .where(or(found(pages.contentJson), found(pages.draftJson)));
  for (const row of pageRows) {
    usages.push({ type: 'page', id: row.id, name: row.title, state: stateOf(row.live, row.draft) });
  }

  const seoRows = await db
    .select({ id: pages.id, title: pages.title })
    .from(pageSettings)
    .innerJoin(pages, eq(pages.id, pageSettings.pageId))
    .where(found(pageSettings.settings));
  for (const row of seoRows) {
    // Listed once per page, as the page that uses it
    if (!usages.some((usage) => usage.type === 'page' && usage.id === row.id)) {
      usages.push({ type: 'page', id: row.id, name: row.title, state: 'published' });
    }
  }

  const entryRows = await db
    .select({
      id: entries.id,
      title: entries.title,
      live: sql<number>`(${found(entries.contentJson)} OR ${found(entries.data)} OR ${found(entries.settings)})`,
      draft: sql<number>`(${found(entries.draftJson)} OR ${found(entries.draftData)})`,
    })
    .from(entries)
    .where(or(found(entries.contentJson), found(entries.draftJson), found(entries.data), found(entries.draftData), found(entries.settings)));
  for (const row of entryRows) {
    usages.push({ type: 'entry', id: row.id, name: row.title, state: stateOf(row.live, row.draft) });
  }

  const templates = await db
    .select({ id: sectionTemplates.id, name: sectionTemplates.name })
    .from(sectionTemplates)
    .where(found(sectionTemplates.contentJson));
  for (const row of templates) {
    usages.push({ type: 'section_template', id: row.id, name: row.name, state: null });
  }

  const globals = await db
    .select({
      id: globalElements.id,
      name: globalElements.title,
      live: found(globalElements.contentJson),
      draft: found(globalElements.draftJson),
    })
    .from(globalElements)
    .where(or(found(globalElements.contentJson), found(globalElements.draftJson)));
  for (const row of globals) {
    usages.push({ type: 'global_element', id: row.id, name: row.name, state: stateOf(row.live, row.draft) });
  }

  const settings = await db
    .select({ key: siteSettings.key })
    .from(siteSettings)
    .where(found(siteSettings.value));
  for (const row of settings) {
    usages.push({ type: 'setting', id: null, name: row.key, state: null });
  }

  const [theme] = await db
    .select({ id: themeSettings.id })
    .from(themeSettings)
    .where(found(themeSettings.settings))
    .limit(1);
  if (theme) usages.push({ type: 'theme', id: null, name: 'Theme', state: null });

  return usages;
}

function stateOf(live: unknown, draft: unknown): 'published' | 'draft' | 'both' {
  if (live && draft) return 'both';
  return draft ? 'draft' : 'published';
}
