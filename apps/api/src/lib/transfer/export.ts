// The content of this site in the shape of a site file. The import also reads the local content with
// this, to see what is the same

import { randomUUID } from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';
import { pack } from 'tar-stream';
import { asc, eq, isNull } from 'drizzle-orm';
import {
  CODE_SETTINGS, contentPermission, DEFAULT_SETTINGS, settingsShape, SITE_FORMAT, SITE_FORMAT_VERSION,
  type MenuItemInput, type Permission, type SettingsKey, type SiteFile, type TransferPart,
} from '@pagepress/types';
import { db, getPrivateUploadsDir, getUploadsDir } from '../db.js';
import {
  contentTypes, entries, entryTerms, globalElements, media, pages, pageSettings, redirects, sectionTemplates,
  siteSettings, styleClasses, taxonomies, terms,
} from '../schema.js';
import { getSettings } from '../settings-service.js';
import { getTheme } from '../theme-service.js';
import { getMenu, listMenus } from '../menus.js';
import { forbidden } from '../errors.js';
import type { Actor } from '../permissions.js';

const SOURCE_KEY = 'siteId';

/** A random ID of this installation */
export async function siteId(): Promise<string> {
  await db.insert(siteSettings).values({ key: SOURCE_KEY, value: randomUUID() }).onConflictDoNothing();
  const [row] = await db.select().from(siteSettings).where(eq(siteSettings.key, SOURCE_KEY));
  return String(row!.value);
}

const PART_PERMISSION: Partial<Record<TransferPart, Permission>> = {
  pages: 'pages.read', templates: 'templates.read', sections: 'templates.read', globals: 'templates.read',
  classes: 'theme.read', theme: 'theme.read', menus: 'menus.update', media: 'media.read', settings: 'settings.read',
  redirects: 'pages.read',
};

export function assertMayExport(actor: Actor, parts: readonly TransferPart[]): void {
  for (const part of parts) {
    const needed = PART_PERMISSION[part];
    if (needed && !actor.permissions.includes(needed)) throw forbidden(`Missing permission: ${needed}`);
  }
}

/** Settings that are safe to move: no code, and nothing that names a page of this site */
export const movableSettings = (Object.keys(settingsShape) as SettingsKey[])
  .filter((key) => key !== 'homepageId' && !CODE_SETTINGS.includes(key));

const items = (list: MenuItemInput[]): unknown[] => list.map((item) => ({ ...item, id: undefined, children: items(item.children) }));

/**
 * The chosen parts. `readable` limits the entries to the types the person may read; without it,
 * everything is read, for comparing
 */
export async function collectSite(parts: ReadonlySet<TransferPart>, readable?: Actor): Promise<SiteFile> {
  const pageSettingsOf = new Map((await db.select().from(pageSettings)).map((row) => [row.pageId, row.settings]));
  const allPages = parts.has('pages') || parts.has('templates')
    ? await db.select().from(pages).where(isNull(pages.deletedAt)).orderBy(asc(pages.createdAt), asc(pages.id)) : [];
  const types = await db.select().from(contentTypes).orderBy(asc(contentTypes.slug));
  const mayRead = (slug: string) => !readable || readable.permissions.includes(contentPermission(slug, 'read') as Permission);
  const slugOf = new Map(types.filter((type) => mayRead(type.slug)).map((type) => [type.id, type.slug]));

  const assigned = await db.select().from(entryTerms);
  const entryRows = parts.has('entries')
    ? (await db.select().from(entries).where(isNull(entries.deletedAt)).orderBy(asc(entries.createdAt), asc(entries.id)))
      .filter((row) => slugOf.has(row.typeId)) : [];
  const termRows = parts.has('types') || parts.has('entries') ? await db.select().from(terms).orderBy(asc(terms.slug)) : [];
  const stored = await getSettings();

  return {
    format: SITE_FORMAT,
    version: SITE_FORMAT_VERSION,
    source: await siteId(),
    exportedAt: new Date().toISOString(),
    media: parts.has('media') ? (await db.select().from(media).orderBy(asc(media.createdAt), asc(media.id))).map((row) => ({
      id: row.id, filename: row.filename, originalName: row.originalName, title: row.title, altText: row.altText,
      access: row.access, focalPoint: row.focalPoint,
    })) : [],
    classes: parts.has('classes') ? (await db.select().from(styleClasses).orderBy(asc(styleClasses.name))).map((row) => ({
      id: row.id, name: row.name, label: row.label, category: row.category, styling: row.styling,
    })) : [],
    globals: parts.has('globals') ? (await db.select().from(globalElements).orderBy(asc(globalElements.title))).map((row) => ({
      id: row.id, locale: row.locale, translationGroup: row.translationGroup, title: row.title, contentJson: row.contentJson, draftJson: row.draftJson,
    })) : [],
    sections: parts.has('sections') ? (await db.select().from(sectionTemplates).where(isNull(sectionTemplates.deletedAt)).orderBy(asc(sectionTemplates.name))).map((row) => ({
      id: row.id, name: row.name, description: row.description, category: row.category, contentJson: row.contentJson,
    })) : [],
    types: parts.has('types') ? types.filter((type) => slugOf.has(type.id)).map((type) => ({
      id: type.id, slug: type.slug, name: type.name, icon: type.icon, fields: type.fields, settings: type.settings,
    })) : [],
    taxonomies: parts.has('types') || parts.has('entries') ? (await db.select().from(taxonomies).orderBy(asc(taxonomies.slug))).map((row) => ({
      id: row.id, slug: row.slug, name: row.name,
      terms: termRows.filter((term) => term.taxonomyId === row.id).map(({ taxonomyId: _taxonomy, ...term }) => term),
    })) : [],
    entries: entryRows.map((row) => ({
      id: row.id, locale: row.locale, translationGroup: row.translationGroup, type: slugOf.get(row.typeId)!, title: row.title, slug: row.slug, data: row.data, draftData: row.draftData,
      contentJson: row.contentJson, draftJson: row.draftJson, settings: row.settings, published: row.published, access: row.access,
      termIds: assigned.filter((term) => term.entryId === row.id).map((term) => term.termId).sort(),
    })),
    pages: allPages.filter((row) => parts.has(row.type === 'template' ? 'templates' : 'pages')).map((row) => ({
      id: row.id, locale: row.locale, translationGroup: row.translationGroup, title: row.title, slug: row.slug, type: row.type, templateType: row.templateType, parentId: row.parentId,
      contentJson: row.contentJson, draftJson: row.draftJson, settings: pageSettingsOf.get(row.id) ?? null,
      published: row.published, isHomepage: row.isHomepage, access: row.access, conditions: row.conditions,
    })),
    menus: parts.has('menus') ? await Promise.all((await listMenus()).map(async (menu) => ({
      id: menu.id, locale: menu.locale, translationGroup: menu.translationGroup, name: menu.name, items: items((await getMenu(menu.id)).items),
    }))) : [],
    redirects: parts.has('redirects') ? (await db.select().from(redirects).orderBy(asc(redirects.fromPath))).map((row) => ({
      fromPath: row.fromPath, toPath: row.toPath, status: row.status,
    })) : [],
    theme: parts.has('theme') ? await themeWithoutFonts() : null,
    settings: parts.has('settings')
      ? Object.fromEntries(movableSettings.map((key) => [key, stored[key as keyof typeof stored] ?? DEFAULT_SETTINGS[key]]))
      : null,
  };
}

/** Font files stay: they are installed again on the other site */
async function themeWithoutFonts(): Promise<Record<string, unknown>> {
  const { colors, typography, elements, breakpoints, spacing } = await getTheme();
  return { colors, typography, elements, breakpoints, spacing };
}

/** The tar file: `site.json` and the media files */
export async function exportSite(actor: Actor, parts: readonly TransferPart[]) {
  assertMayExport(actor, parts);
  const site = await collectSite(new Set(parts), actor);
  const archive = pack();
  archive.entry({ name: 'site.json' }, JSON.stringify(site));
  const access = new Map(site.media.map((item) => [item.filename, item.access]));
  for (const [filename, restricted] of access) {
    const dir = restricted ? getPrivateUploadsDir() : getUploadsDir();
    const data = await fs.readFile(path.join(dir, path.basename(filename))).catch(() => null);
    if (data) archive.entry({ name: `media/${filename}` }, data);
  }
  archive.finalize();
  return archive;
}
