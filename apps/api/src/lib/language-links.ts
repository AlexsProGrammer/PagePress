// Where a page or an entry is in the other languages: for hreflang, the language switch and the sitemap.
// Only what is published, visible to everyone and allowed in search results counts

import { and, eq, isNull, or } from 'drizzle-orm';
import { extraLanguages, languageName, languageOf, type SiteLanguage } from '@pagepress/types';
import { db } from './db.js';
import { entries, pages, pageSettings } from './schema.js';
import type { StoredSettings } from './settings-service.js';

export interface Alternate {
  locale: string;
  /** Without the address of the site */
  path: string;
  noIndex: boolean;
  restricted: boolean;
}

const hidden = (settings: Record<string, unknown> | null) => (settings?.seo as { noIndex?: unknown } | undefined)?.noIndex === true;

/** The published versions of a page or an entry in the languages of the site, the thing itself included */
export async function alternatesOf(kind: 'page' | 'entry', id: string, settings: StoredSettings): Promise<Alternate[]> {
  const active = new Set(['', ...extraLanguages(settings)]);
  const table = kind === 'page' ? pages : entries;
  const [own] = await db.select({ group: table.translationGroup }).from(table).where(eq(table.id, id));
  if (!own) return [];
  const group = own.group ?? id;
  const where = and(or(eq(table.translationGroup, group), eq(table.id, group)), eq(table.published, true), isNull(table.deletedAt));

  const rows = kind === 'page'
    ? await db.select({ locale: pages.locale, path: pages.path, isHomepage: pages.isHomepage, access: pages.access, settings: pageSettings.settings })
      .from(pages).leftJoin(pageSettings, eq(pageSettings.pageId, pages.id)).where(where)
    : (await db.select({ locale: entries.locale, path: entries.path, access: entries.access, settings: entries.settings })
      .from(entries).where(where)).map((row) => ({ ...row, isHomepage: false }));

  return rows.flatMap((row) => {
    const path = row.isHomepage ? '/' : row.path;
    return path && active.has(row.locale)
      ? [{ locale: row.locale, path, noIndex: hidden(row.settings), restricted: !!row.access }]
      : [];
  });
}

/** The `hreflang` links of a page. Nothing while it exists in one language only */
export function hreflangTags(alternates: readonly Alternate[], settings: StoredSettings, baseUrl: string): string {
  const shown = alternates.filter((one) => !one.noIndex && !one.restricted);
  if (!baseUrl || shown.length < 2) return '';
  const link = (tag: string, path: string) =>
    `<link rel="alternate" hreflang="${tag}" href="${`${baseUrl}${path}`.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}" />`;
  const main = shown.find((one) => one.locale === '');
  return [
    ...shown.map((one) => link(one.locale || settings.language, one.path)),
    ...(main ? [link('x-default', main.path)] : []),
  ].join('\n  ');
}

/** The homepage of each language that has one */
async function homeAddresses(settings: StoredSettings): Promise<Map<string, string>> {
  const [home] = await db.select({ id: pages.id }).from(pages).where(and(eq(pages.isHomepage, true), eq(pages.published, true)));
  const found = home ? await alternatesOf('page', home.id, settings) : [];
  return new Map(found.map((one) => [one.locale, one.path]));
}

/** The entries of the language switch: the same page where there is one, else the homepage of the language */
export async function languageLinks(
  settings: StoredSettings,
  current: SiteLanguage,
  alternates: readonly Alternate[],
  /** The address without its language, for lists and for showing the main language */
  rest: string,
): Promise<Array<{ tag: string; name: string; url: string; current: boolean }>> {
  const homes = await homeAddresses(settings);
  return ['', ...extraLanguages(settings)].flatMap((locale) => {
    const language = languageOf(settings, locale);
    const same = alternates.find((one) => one.locale === locale)?.path;
    // With the main language in place of missing translations, every address exists in every language
    const url = locale === current.locale ? `${language.prefix}${rest === '/' ? '' : rest}` || '/'
      : same ?? (language.fallback ? `${language.prefix}${rest === '/' ? '' : rest}` || '/' : homes.get(locale));
    return url ? [{ tag: language.tag, name: languageName(language.tag), url, current: locale === current.locale }] : [];
  });
}
