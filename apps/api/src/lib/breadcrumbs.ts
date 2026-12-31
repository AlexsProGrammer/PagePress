// The way from the homepage to what is shown, for the Breadcrumbs block, menus and structured data

import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { Crumb } from '@pagepress/types';
import { db } from './db.js';
import { entryTerms, pages, taxonomies, terms } from './schema.js';
import { listTypes } from './content-types.js';
import { baseOfType } from './page-paths.js';
import type { Listing } from './page-renderer.js';
import type { StoredSettings } from './settings-service.js';

const HOME: Crumb = { label: 'Home', url: '/' };

export interface TrailSource {
  title: string;
  path: string;
  isHomepage: boolean;
  parentId: string | null;
  entry?: { id: string; typeId: string };
  listing?: Listing;
}

/** The pages above one, from the top. An offline one is left out, so that its title stays private */
async function parentCrumbs(parentId: string | null): Promise<Crumb[]> {
  const trail: Crumb[] = [];
  const seen = new Set<string>();
  let next = parentId;
  while (next && !seen.has(next)) {
    seen.add(next);
    const [page] = await db.select({
      title: pages.title, path: pages.path, parentId: pages.parentId, published: pages.published, isHomepage: pages.isHomepage,
    }).from(pages).where(and(eq(pages.id, next), isNull(pages.deletedAt)));
    if (!page) break;
    if (page.published && !page.isHomepage) trail.unshift({ label: page.title, url: page.path });
    next = page.parentId;
  }
  return trail;
}

export async function buildTrail(source: TrailSource, settings: StoredSettings, prefix = ''): Promise<Crumb[]> {
  const trail = await trailOf(source, settings);
  if (!prefix) return trail;
  // In another language the homepage and the lists are below its code
  return trail.map((crumb, index) => {
    if (index === 0) return { ...crumb, url: prefix };
    const url = crumb.url;
    return url && url !== prefix && !url.startsWith(`${prefix}/`) && (source.entry || source.listing) && index < trail.length - 1
      ? { ...crumb, url: `${prefix}${url}` }
      : crumb;
  });
}

async function trailOf(source: TrailSource, settings: StoredSettings): Promise<Crumb[]> {
  if (source.isHomepage) return [HOME];
  const here: Crumb = { label: source.title, url: source.path || null };
  const types = source.entry || source.listing ? await listTypes() : [];

  if (source.entry) {
    const type = types.find((one) => one.id === source.entry!.typeId);
    const base = type && baseOfType(type, settings.blogBasePath);
    if (!type || !base) return [HOME, here];
    const slugs = type.settings.taxonomies;
    const [term] = slugs.length === 0 ? [] : await db
      .select({ name: terms.name, slug: terms.slug, taxonomy: taxonomies.slug })
      .from(entryTerms)
      .innerJoin(terms, eq(terms.id, entryTerms.termId))
      .innerJoin(taxonomies, eq(taxonomies.id, terms.taxonomyId))
      .where(and(eq(entryTerms.entryId, source.entry.id), inArray(taxonomies.slug, slugs)))
      .orderBy(asc(taxonomies.slug), asc(terms.name)).limit(1);
    return [
      HOME,
      { label: type.name, url: base },
      ...(term ? [{ label: term.name, url: `${base}/${term.taxonomy}/${term.slug}` }] : []),
      here,
    ];
  }

  if (source.listing?.kind === 'category') {
    const type = types.find((one) => one.slug === source.listing!.info.type);
    const base = type && baseOfType(type, settings.blogBasePath);
    return [HOME, ...(type && base ? [{ label: type.name, url: base }] : []), here];
  }

  return [HOME, ...await parentCrumbs(source.parentId), here];
}
