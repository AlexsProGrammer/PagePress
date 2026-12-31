// The published templates and which of them shows what. All of them are read in one query per page

import { and, eq, inArray, isNull } from 'drizzle-orm';
import { chooseTemplate, type TemplateKind, type TemplateTarget } from '@pagepress/types';
import { db } from './db.js';
import { entryTerms, pages, terms } from './schema.js';

export interface LiveTemplate {
  id: string;
  title: string;
  kind: TemplateKind;
  conditions: typeof pages.$inferSelect['conditions'];
  content: Record<string, unknown> | null;
  createdAt: number;
}

/** The templates of a language, and those of the main language that have no translation */
export function inLanguage<T extends { id: string; locale: string; translationGroup: string | null }>(rows: T[], locale: string): T[] {
  const translated = new Set(rows.filter((row) => row.locale === locale).flatMap((row) => row.translationGroup ?? []));
  return rows.filter((row) => row.locale === locale || (row.locale === '' && !translated.has(row.id)));
}

export async function loadTemplates(locale = ''): Promise<LiveTemplate[]> {
  const rows = await db.select({
    id: pages.id, title: pages.title, kind: pages.templateType, conditions: pages.conditions,
    content: pages.contentJson, createdAt: pages.createdAt, locale: pages.locale, translationGroup: pages.translationGroup,
  }).from(pages).where(and(
    eq(pages.type, 'template'), eq(pages.published, true), isNull(pages.deletedAt),
    inArray(pages.templateType, ['header', 'footer', 'notfound', 'single', 'archive', 'category', 'search']),
  ));
  return inLanguage(rows, locale).map((row) => ({ ...row, kind: row.kind!, createdAt: row.createdAt.getTime() }));
}

/** A template has something to show once an element is on it */
const hasElements = (content: Record<string, unknown> | null) =>
  !!(content?.ROOT as { nodes?: unknown[] } | undefined)?.nodes?.length;

export function templateFor(templates: readonly LiveTemplate[], kind: TemplateKind, target: TemplateTarget): LiveTemplate | null {
  // An empty header or footer means "none here". An empty entry template would show nothing at all
  const candidates = templates.filter((template) => template.kind === kind
    && (kind === 'header' || kind === 'footer' || kind === 'notfound' || hasElements(template.content)));
  const { winner } = chooseTemplate(candidates, target);
  return candidates.find((template) => template.id === winner?.id) ?? null;
}

/** The categories and tags of an entry, only read when a template asks for one */
export async function termIdsFor(templates: readonly LiveTemplate[], entryId: string): Promise<string[]> {
  const asked = templates.some(({ conditions }) =>
    [...(conditions?.include ?? []), ...(conditions?.exclude ?? [])].some((rule) => rule.kind === 'term'));
  if (!asked) return [];
  // A rule that names a term of the main language holds for its translations too
  const rows = await db.select({ termId: entryTerms.termId, group: terms.translationGroup }).from(entryTerms)
    .innerJoin(terms, eq(terms.id, entryTerms.termId)).where(eq(entryTerms.entryId, entryId));
  return rows.flatMap((row) => [row.termId, ...(row.group && row.group !== row.termId ? [row.group] : [])]);
}
