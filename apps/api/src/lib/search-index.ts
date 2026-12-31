// The site search over titles and texts, with SQLite FTS5. Everything about FTS is in this file,
// since another database would need another solution.
//
// Triggers (in the migration) only note in `search_dirty` what changed. The text is taken from the
// published content here, before a search, so that drafts can never be found

import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { extractSearchText } from './search-text.js';
import { db } from './db.js';
import { contentTypes, entries, pageSettings, pages } from './schema.js';

export interface SearchHit {
  id: string;
  kind: 'page' | 'entry';
}

const isNoIndex = (settings: unknown) => (settings as { seo?: { noIndex?: unknown } } | null)?.seo?.noIndex === true;

const chunks = <T,>(list: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/** Bring the index up to date with what changed since the last search */
export async function refreshSearchIndex(): Promise<void> {
  const dirty = (await db.all<{ id: string }>(sql`SELECT id FROM search_dirty`)).map((row) => row.id);
  if (dirty.length === 0) return;

  for (const ids of chunks(dirty, 100)) {
    const entryRows = await db.select({
      id: entries.id, title: entries.title, data: entries.data, contentJson: entries.contentJson,
      settings: entries.settings, fields: contentTypes.fields,
    }).from(entries).innerJoin(contentTypes, eq(contentTypes.id, entries.typeId))
      .where(and(inArray(entries.id, ids), eq(entries.published, true), isNull(entries.deletedAt), sql`${entries.path} IS NOT NULL`));
    const pageRows = await db.select({
      id: pages.id, title: pages.title, contentJson: pages.contentJson, settings: pageSettings.settings,
    }).from(pages).leftJoin(pageSettings, eq(pageSettings.pageId, pages.id))
      .where(and(inArray(pages.id, ids), eq(pages.type, 'page'), eq(pages.published, true), isNull(pages.deletedAt)));

    const found = [
      ...entryRows.filter((row) => !isNoIndex(row.settings)).map((row) => ({
        id: row.id, kind: 'entry', title: row.title, body: extractSearchText(row.contentJson, row.fields, row.data),
      })),
      ...pageRows.filter((row) => !isNoIndex(row.settings)).map((row) => ({
        id: row.id, kind: 'page', title: row.title, body: extractSearchText(row.contentJson),
      })),
    ];
    const list = sql.join(ids.map((id) => sql`${id}`), sql`, `);
    await db.batch([
      db.run(sql`DELETE FROM search_index WHERE id IN (${list})`),
      db.run(sql`DELETE FROM search_dirty WHERE id IN (${list})`),
      ...found.map((row) => db.run(sql`INSERT INTO search_index (id, kind, title, body) VALUES (${row.id}, ${row.kind}, ${row.title}, ${row.body})`)),
    ]);
  }
}

/** The words of a search, each as the start of a word. Nothing of it is read as FTS syntax */
export function matchExpression(text: string): string {
  return text.slice(0, 200).split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 10).map((word) => `"${word}"*`).join(' ');
}

export async function searchIds(text: string, limit = 200): Promise<SearchHit[]> {
  const match = matchExpression(text);
  if (!match) return [];
  await refreshSearchIndex();
  // A title counts more than the text
  return db.all<SearchHit>(sql`SELECT id, kind FROM search_index WHERE search_index MATCH ${match}
    ORDER BY bm25(search_index, 0, 0, 5.0, 1.0), id LIMIT ${limit}`);
}
