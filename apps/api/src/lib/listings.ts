// The addresses that list entries: the archive of a type, its category pages, the search, and the
// feed of the posts. A page at one of these addresses wins over them

import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { languagePrefix, systemText, type ContentType, type SiteLanguage } from '@pagepress/types';
import { db } from './db.js';
import { contentTypes, entries, entryTerms, taxonomies, terms } from './schema.js';
import { listTypes } from './content-types.js';
import { entryAccessSql, typeIsPublic, PUBLIC } from './access.js';
import { baseOfType } from './page-paths.js';
import type { Listing } from './page-renderer.js';
import type { StoredSettings } from './settings-service.js';

export const SEARCH_PATH = '/search';
const FEED = '/feed.xml';
const FEED_ITEMS = 20;

async function publicTypes(settings: StoredSettings): Promise<Array<{ type: ContentType; base: string }>> {
  return (await listTypes()).flatMap((type) => {
    const base = baseOfType(type, settings.blogBasePath);
    return base ? [{ type, base }] : [];
  });
}

export async function findListing(
  path: string,
  params: Readonly<Record<string, string>>,
  settings: StoredSettings,
  lang?: SiteLanguage,
): Promise<Listing | null> {
  const locale = lang?.locale ?? '';
  const text = (english: string, values?: Record<string, string>) => systemText(lang?.multilingual ? lang.tag : undefined, english, values);
  const types = await publicTypes(settings);
  const archive = types.find(({ base }) => base === path);
  if (archive) {
    return {
      kind: 'archive',
      info: { type: archive.type.slug, title: archive.type.name },
      ...(archive.type.slug === 'post' && settings.siteUrl && { feed: `${archive.base}${FEED}` }),
    };
  }

  // <base>/<taxonomy>/<term>
  for (const { type, base } of types) {
    if (!path.startsWith(`${base}/`)) continue;
    const [taxonomy, term, more] = path.slice(base.length + 1).split('/');
    if (!taxonomy || !term || more !== undefined || !type.settings.taxonomies.includes(taxonomy)) continue;
    const [found] = await db.select({ id: terms.id, name: terms.name, slug: terms.slug }).from(terms)
      .innerJoin(taxonomies, eq(taxonomies.id, terms.taxonomyId))
      .where(and(eq(taxonomies.slug, taxonomy), eq(terms.slug, term), inArray(terms.locale, ['', locale])))
      // The term of the language goes before the one of the main language
      .orderBy(desc(terms.locale));
    if (found) return { kind: 'category', info: { type: type.slug, title: found.name, term: found } };
  }

  if (path === SEARCH_PATH) {
    const search = (params.q ?? '').trim().slice(0, 200);
    return { kind: 'search', info: { type: 'page', title: search ? text('Search results for “{q}”', { q: search }) : text('Search'), search } };
  }
  return null;
}

/** The archives and category pages that have published entries, for the sitemap. Without the prefix of the language */
export async function listingAddresses(settings: StoredSettings, locale = ''): Promise<string[]> {
  const live = and(eq(entries.published, true), isNull(entries.deletedAt), isNull(entries.access), eq(entries.locale, locale));
  const used = await db.selectDistinct({ typeId: entries.typeId }).from(entries).where(live);
  const assigned = await db.selectDistinct({ typeId: entries.typeId, taxonomy: taxonomies.slug, term: terms.slug })
    .from(entryTerms)
    .innerJoin(entries, eq(entries.id, entryTerms.entryId))
    .innerJoin(terms, eq(terms.id, entryTerms.termId))
    .innerJoin(taxonomies, eq(taxonomies.id, terms.taxonomyId))
    .where(live);
  return (await publicTypes(settings)).filter(({ type }) => typeIsPublic(type)).filter(({ type }) => used.some((row) => row.typeId === type.id)).flatMap(({ type, base }) => [
    base,
    ...assigned.filter((row) => row.typeId === type.id).map((row) => `${base}/${row.taxonomy}/${row.term}`),
  ]);
}

const xml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  // Characters XML does not allow at all
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

/** The start of the text of the first text field, without markup */
function excerpt(type: { fields: Array<{ key: string; type: string }> }, data: Record<string, unknown>): string {
  const field = type.fields.find((one) => (one.type === 'longtext' || one.type === 'richtext') && typeof data[one.key] === 'string');
  if (!field) return '';
  const text = String(data[field.key]).replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  return text.length > 300 ? `${text.slice(0, 300)}…` : text;
}

/** The RSS feed of the posts, when `path` is its address. It needs the address of the site */
export async function rssFeed(path: string, settings: StoredSettings, locale = ''): Promise<string | null> {
  if (!path.endsWith(FEED) || !settings.siteUrl) return null;
  const post = (await publicTypes(settings)).find(({ type }) => type.slug === 'post');
  // A feed is only for what everyone may read
  if (!post || path !== `${post.base}${FEED}` || !typeIsPublic(post.type)) return null;

  const base = settings.siteUrl.replace(/\/$/, '');
  const prefix = languagePrefix(locale);
  const rows = await db.select({
    title: entries.title, path: entries.path, data: entries.data, publishedAt: entries.publishedAt,
    createdAt: entries.createdAt, settings: entries.settings,
  }).from(entries)
    .innerJoin(contentTypes, eq(contentTypes.id, entries.typeId))
    .where(and(
      inArray(contentTypes.slug, ['post']), eq(entries.locale, locale), eq(entries.published, true), isNull(entries.deletedAt), sql`${entries.path} IS NOT NULL`,
      entryAccessSql([post.type], PUBLIC),
    ))
    .orderBy(desc(entries.publishedAt)).limit(FEED_ITEMS);

  const items = rows
    .filter((row) => (row.settings as { seo?: { noIndex?: boolean } } | null)?.seo?.noIndex !== true)
    .map((row) => [
      '  <item>',
      `    <title>${xml(row.title)}</title>`,
      `    <link>${xml(base + row.path)}</link>`,
      `    <guid>${xml(base + row.path)}</guid>`,
      `    <pubDate>${(row.publishedAt ?? row.createdAt).toUTCString()}</pubDate>`,
      `    <description>${xml(excerpt(post.type, row.data))}</description>`,
      '  </item>',
    ].join('\n'));

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0">',
    '<channel>',
    `  <title>${xml(settings.siteTitle)}</title>`,
    `  <link>${xml(base + prefix + post.base)}</link>`,
    `  <description>${xml(settings.siteDescription || settings.siteTitle)}</description>`,
    ...items,
    '</channel>',
    '</rss>',
  ].join('\n');
}
